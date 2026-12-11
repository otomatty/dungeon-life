import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import {
	BUILDINGS_LAYOUT,
	chunkLocations,
	extendSkirt,
	vertexBounds,
	writeBuildings,
	writeGround,
} from "../../prototypes/shibuya/src/shared/chunkFormat.ts";
import type {
	BuildingInfo,
	BuildingVertex,
	Chunk,
	ChunkLocation,
	World,
} from "../../prototypes/shibuya/src/shared/chunkFormat.ts";
import { METERS_PER_UNIT, enuFrame, enuToGame } from "../../prototypes/shibuya/src/shared/geo.ts";
import type { Geodetic, Vec3 } from "../../prototypes/shibuya/src/shared/geo.ts";
import {
	buildGround,
	footprintMinHeight,
	markCliffs,
	median,
	sampleTriangle,
} from "../../prototypes/shibuya/src/shared/grid.ts";
import type { Ground, RoadTriangle } from "../../prototypes/shibuya/src/shared/grid.ts";
import { AtlasOverflow, packAtlas } from "../../prototypes/shibuya/src/shared/pack.ts";
import { RASTER_PADDING } from "../../prototypes/shibuya/src/shared/raster.ts";
import { cross, dot, groupPlanes, normalize, subtract } from "../../prototypes/shibuya/src/shared/planes.ts";
import { parseRights } from "../../prototypes/shibuya/src/shared/rights.ts";
import { column, decodedTiles } from "./decode.ts";
import type { DecodedTriangle } from "./decode.ts";
import { PLAYER_RADIUS, reachableCells } from "../../prototypes/shibuya/src/shared/walk.ts";
import { CENTER, DATASETS, RADIUS, loadDem, tiles } from "./fetch.ts";
import { GROUND_PIXELS_PER_METER, groundPng, layoutBuilding, writeBuildingAtlas } from "./images.ts";

const OUT = new URL("../../prototypes/shibuya/public/chunk/", import.meta.url);
const PUBLIC_OUT = new URL("../../prototypes/shibuya/public/chunk-public/", import.meta.url);
const RIGHTS = new URL("../../prototypes/shibuya/art/rights.json", import.meta.url);
const PIXELS_PER_METER = 4;
const ROOF_PIXELS_PER_METER = 2;
const GRID = { minEast: -RADIUS, maxNorth: RADIUS, width: RADIUS * 2, height: RADIUS * 2 };
const CHUNKS = chunkLocations(GRID);
const ELEVATION_CREDIT =
	"標高: 国土地理院 標高タイル(DEM5A)を加工して使用。https://maps.gsi.go.jp/development/ichiran.html";
const ROAD_KINDS = new Map<unknown, number>([
	["車道部", 1],
	["車道交差部", 2],
	["歩道部", 3],
	["島", 4],
]);

function nearestRoadHeight(roads: readonly RoadTriangle[]): number {
	let distance = Infinity;
	let up = NaN;
	const consider = (candidateDistance: number, candidateUp: number) => {
		if (candidateDistance < distance || (candidateDistance === distance && candidateUp > up)) {
			distance = candidateDistance;
			up = candidateUp;
		}
	};
	for (const { positions: triangle } of roads) {
		const atOrigin = sampleTriangle(triangle, 0, 0);
		if (atOrigin !== undefined) {
			consider(0, atOrigin);
			continue;
		}
		const [a, b, c] = triangle;
		for (const [start, end] of [
			[a, b],
			[b, c],
			[c, a],
		] as const) {
			const [x, y, z] = subtract(end, start);
			const length = x * x + y * y;
			const mix = length === 0 ? 0 : Math.max(0, Math.min(1, -(start[0] * x + start[1] * y) / length));
			consider(Math.hypot(start[0] + mix * x, start[1] + mix * y), start[2] + mix * z);
		}
	}
	if (!Number.isFinite(up)) throw new Error("No road surface near chunk origin");
	return up;
}

function modelChunk(triangles: readonly DecodedTriangle[]): string | undefined {
	let minEast = Infinity;
	let maxEast = -Infinity;
	let minNorth = Infinity;
	let maxNorth = -Infinity;
	for (const { positions } of triangles) {
		for (const [east, north] of positions) {
			minEast = Math.min(minEast, east);
			maxEast = Math.max(maxEast, east);
			minNorth = Math.min(minNorth, north);
			maxNorth = Math.max(maxNorth, north);
		}
	}
	const east = (minEast + maxEast) / 2;
	const north = (minNorth + maxNorth) / 2;
	return CHUNKS.find(
		({ minEast: west, maxNorth: top, size }) =>
			east >= west && east < west + size && north <= top && north > top - size,
	)?.id;
}

type BuildingTags = Pick<BuildingInfo, "id" | "kind" | "name" | "usage" | "height" | "storeys">;

async function loadBuildings(origin: Geodetic, dataset: "bldg_lod2" | "frn_lod3", kind: BuildingInfo["kind"]) {
	const buildings = new Map<string, { tags: BuildingTags; triangles: DecodedTriangle[]; chunkId: string }>();
	for await (const { features, batch, binary } of decodedTiles(tiles(dataset), enuFrame(origin))) {
		for (const [row, triangles] of features) {
			const attr = (key: string) => column(batch, binary, key, row);
			const id = attr("gml_id");
			if (typeof id !== "string" || id.length === 0) throw new Error("Missing building gml_id");
			if (buildings.has(id)) continue;
			const chunkId = modelChunk(triangles);
			if (chunkId === undefined) continue;
			const text = (key: string) => {
				const value = attr(key);
				return typeof value === "string" ? value : null;
			};
			const positive = (key: string) => {
				const value = attr(key);
				return typeof value === "number" && Number.isFinite(value) && value > 0 && value !== 9999 ? value : null;
			};
			buildings.set(id, {
				tags: {
					id,
					kind,
					name: text("gml:name"),
					usage: text("bldg:usage"),
					height: positive("bldg:measuredHeight"),
					storeys: positive("bldg:storeysAboveGround"),
				},
				triangles,
				chunkId,
			});
		}
	}
	return buildings;
}

function attribution(): string {
	return `# 出典

国土交通省 Project PLATEAU「3D 都市モデル（東京都渋谷区）2025 年度」を加工して作成。

- [建築物モデル（渋谷区）LOD2・テクスチャ付き 3D Tiles](${DATASETS.bldg_lod2}tileset.json)
- [道路モデル（渋谷区）LOD3 3D Tiles](${DATASETS.tran_lod3}tileset.json)
- [都市設備モデル（渋谷区）LOD3 3D Tiles](${DATASETS.frn_lod3}tileset.json)

元データは PLATEAU のデータ目録([https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets](https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets))の \`13113_bldg_lod2\`、\`13113_tran_lod3\`、\`13113_frn_lod3\` です。ライセンスと利用条件は [PLATEAU の案内](https://www.mlit.go.jp/plateau/start-guide/)と各データの配布ページに従います。

${ELEVATION_CREDIT}
`;
}

function atlasLayout(
	buildings: readonly {
		tags: BuildingTags;
		planes: ReturnType<typeof groupPlanes<DecodedTriangle>>;
		generic: boolean;
	}[],
	density: number,
	roofDensity: number,
) {
	const sourceLayouts = buildings.map(({ tags, planes }) => layoutBuilding(planes, density, roofDensity, tags.kind));
	const layouts = buildings.map(({ tags, planes, generic }, index) => {
		const source = sourceLayouts[index];
		if (!source) throw new Error("Missing source sheet layout");
		return generic && tags.kind === "building" ? layoutBuilding(planes, density, roofDensity, tags.kind, true) : source;
	});
	return { sourceLayouts, layouts, ...packAtlas(layouts) };
}

function chunkJson(chunk: Chunk): string {
	// Keep the three-number bounds vectors on one line, as the project formatter does.
	return (
		JSON.stringify(chunk, null, "\t").replaceAll(
			/\[\n\t+(-?[\d.e+-]+),\n\t+(-?[\d.e+-]+),\n\t+(-?[\d.e+-]+)\n\t+\]/gu,
			"[$1, $2, $3]",
		) + "\n"
	);
}

type Model = {
	tags: BuildingTags;
	planes: ReturnType<typeof groupPlanes<DecodedTriangle>>;
	generic: boolean;
	groundMinMeters: number;
};

function reachable(cells: Uint8Array): number {
	return cells.reduce((sum, cell) => sum + cell, 0);
}

async function build(density: number, roofDensity: number, publicBuild: boolean): Promise<void> {
	const ledger: unknown = JSON.parse(await readFile(RIGHTS, "utf8"));
	const rights = parseRights(ledger);
	const rightsCounts = { reviewed: 0, licensed: 0, unreviewed: 0 };
	const roads: RoadTriangle[] = [];
	for await (const { features, batch, binary } of decodedTiles(tiles("tran_lod3"), enuFrame(CENTER))) {
		for (const [row, triangles] of features) {
			const kind = ROAD_KINDS.get(column(batch, binary, "tran:function", row)) ?? 0;
			for (const { positions } of triangles) roads.push({ positions, kind });
		}
	}
	const origin = { ...CENTER, height: nearestRoadHeight(roads) };
	const buildings = await loadBuildings(origin, "bldg_lod2", "building");
	const furniture = await loadBuildings(origin, "frn_lod3", "furniture");
	const models = [...buildings.values(), ...furniture.values()];
	const collision = [...buildings.values()].flatMap(({ triangles }) => triangles.map(({ positions }) => positions));
	const shift = ([east, north, up]: Vec3): Vec3 => [east, north, up - origin.height];
	const { ground, terrain, roadHeights } = buildGround(
		GRID,
		roads.map(({ positions: [a, b, c], kind }) => ({ positions: [shift(a), shift(b), shift(c)], kind })),
		collision,
		await loadDem(GRID),
	);
	const walkMap = { grid: GRID, ground, metersPerUnit: METERS_PER_UNIT };
	const start = { x: 0, z: 0 };
	const before = reachableCells(walkMap, start, PLAYER_RADIUS);
	const cliffs = markCliffs(GRID, ground, roadHeights);
	const after = reachableCells(walkMap, start, PLAYER_RADIUS);
	const roadCount = (cells: Uint8Array) =>
		cells.reduce((sum, cell, index) => sum + (Number.isFinite(roadHeights[index]) ? cell : 0), 0);
	const roadsBefore = roadCount(before);
	const roadsAfter = roadCount(after);
	console.log(
		`Cliffs: ${cliffs} cells. Reachable from origin: ${reachable(before)} → ${reachable(after)} cells, ${roadsBefore} → ${roadsAfter} road cells`,
	);
	if (roadsAfter < roadsBefore * 0.95 || reachable(after) < reachable(before) * 0.95) {
		for (const { id, minEast, maxNorth, size } of CHUNKS) {
			let lost = 0;
			let roadsLost = 0;
			for (let row = GRID.maxNorth - maxNorth; row < GRID.maxNorth - maxNorth + size; row++) {
				for (let col = minEast - GRID.minEast; col < minEast - GRID.minEast + size; col++) {
					const index = row * GRID.width + col;
					if (before[index] === 0 || after[index] !== 0) continue;
					lost++;
					if (Number.isFinite(roadHeights[index])) roadsLost++;
				}
			}
			if (lost > 0) console.log(`${id}: lost ${lost} reachable cells (${roadsLost} road)`);
		}
	}
	const out = publicBuild ? PUBLIC_OUT : OUT;
	const chunks = await Promise.all(
		CHUNKS.map((location) => {
			const grouped = models
				.filter(({ chunkId }) => chunkId === location.id)
				.map(({ tags, triangles }) => {
					const status = rights.get(tags.id)?.status ?? "unreviewed";
					if (tags.kind === "building") rightsCounts[status]++;
					// Keep untextured furniture out of the textured palette so its fallback color stays exact.
					const planes =
						tags.kind === "building"
							? groupPlanes(triangles)
							: [
									...groupPlanes(triangles.filter(({ texture }) => texture !== null)),
									...groupPlanes(triangles.filter(({ texture }) => texture === null)),
								];
					const groundMinMeters =
						tags.kind === "building"
							? footprintMinHeight(
									GRID,
									ground.heights,
									triangles.map(({ positions }) => positions),
								)
							: Infinity;
					return { tags, planes, groundMinMeters, generic: publicBuild && status === "unreviewed" };
				});
			return buildChunk(location, grouped, ground, new URL(location.dir + "/", out), density, roofDensity, publicBuild);
		}),
	);
	const lowered = chunks.flat();
	const world: World = {
		version: 3,
		center: origin,
		metersPerUnit: METERS_PER_UNIT,
		grid: { ...GRID, cellMeters: 1, pixelsPerMeter: GROUND_PIXELS_PER_METER },
		ground: "ground.bin",
		terrain,
		chunks: CHUNKS,
		attribution: `国土交通省 Project PLATEAU「3D 都市モデル（東京都渋谷区）2025 年度」を加工して作成。
${ELEVATION_CREDIT}`,
	};
	console.log(
		`Building rights: ${rightsCounts.reviewed} reviewed, ${rightsCounts.licensed} licensed, ${rightsCounts.unreviewed} unreviewed`,
	);
	console.log(
		`Terrain: ${terrain.minHeight.toFixed(3)} to ${terrain.maxHeight.toFixed(3)} m, offset ${terrain.offset.toFixed(3)} m, ${terrain.elevatedCells} cells with rejected road heights`,
	);
	console.log(
		`Building skirts: ${lowered.length} extended, median ${(lowered.length > 0 ? median(lowered) : 0).toFixed(3)} m, max ${Math.max(0, ...lowered).toFixed(3)} m`,
	);
	await Promise.all([
		writeFile(new URL("world.json", out), JSON.stringify(world, null, "\t") + "\n"),
		writeFile(new URL(world.ground, out), writeGround(ground)),
		writeFile(new URL("ATTRIBUTION.md", out), attribution()),
		...["chunk.json", "buildings.bin", "atlas.png", "ground.png"].map(async (name) => {
			try {
				await unlink(new URL(name, out));
			} catch (error) {
				if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
			}
		}),
	]);
}

async function buildChunk(
	location: ChunkLocation,
	grouped: readonly Model[],
	ground: Ground,
	out: URL,
	density: number,
	roofDensity: number,
	publicBuild: boolean,
): Promise<number[]> {
	if (grouped.length > 65535) throw new Error(`Too many models in ${location.id}`);
	const {
		sourceLayouts,
		layouts,
		placements,
		width: atlasWidth,
		height: atlasHeight,
	} = atlasLayout(grouped, density, roofDensity);
	const atlasSize = { width: atlasWidth, height: atlasHeight };
	const sheets = grouped.map(({ tags, planes, generic, groundMinMeters }, index) => {
		const layout = layouts[index];
		const sourceLayout = sourceLayouts[index];
		const rect = placements[index];
		if (!layout || !sourceLayout || !rect) throw new Error(`Missing atlas placement for ${tags.id}`);
		return { tags, id: tags.id, kind: tags.kind, planes, layout, sourceLayout, rect, generic, groundMinMeters };
	});
	const vertices: BuildingVertex[] = [];
	const infos: BuildingInfo[] = [];
	const lowered: number[] = [];
	const errors = [];
	const extentErrors = [];
	const triangleCounts = { building: 0, furniture: 0 };
	for (const { tags, planes: buildingPlanes, layout, rect, groundMinMeters } of sheets) {
		if (buildingPlanes.length === 0) throw new Error(`Building has no faces: ${tags.id}`);
		const firstVertex = vertices.length;
		let roofArea = 0;
		let roofIntegral = 0;
		for (const [index, plane] of buildingPlanes.entries()) {
			const face = layout.faces[index];
			if (!face) throw new Error("Missing atlas face placement");
			triangleCounts[tags.kind] += plane.triangles.length;
			for (const { positions, normals } of plane.triangles) {
				const [a, b, c] = positions;
				const projectedArea = cross(subtract(b, a), subtract(c, a))[2] / 2;
				if (projectedArea > 0) {
					roofArea += projectedArea;
					roofIntegral += (projectedArea * (a[2] + b[2] + c[2])) / 3;
				}
				for (const i of [0, 1, 2] as const) {
					const point = positions[i];
					const u = (dot(point, plane.u) - plane.minU) / (plane.maxU - plane.minU || 1);
					const v = (plane.maxV - dot(point, plane.v)) / (plane.maxV - plane.minV || 1);
					const [x, y, z] = enuToGame(point);
					vertices.push({
						position: [Math.fround(x), Math.fround(y), Math.fround(z)],
						normal: enuToGame(normalize(normals[i]), 1),
						uv: [
							(rect.x + face.x + RASTER_PADDING + u * (face.width - 2 * RASTER_PADDING)) / atlasWidth,
							(rect.y + face.y + RASTER_PADDING + v * (face.height - 2 * RASTER_PADDING)) / atlasHeight,
						],
						building: infos.length,
					});
				}
			}
		}
		const box = vertexBounds(vertices, firstVertex);
		if (tags.height !== null) {
			const base = box.min[1] * METERS_PER_UNIT;
			// Compare the reported height with the mean level of the upward-facing surfaces.
			// Keep full extents separate so rooftop structures still contribute to the bounds.
			const roof = roofArea > 0 ? roofIntegral / roofArea : box.max[1] * METERS_PER_UNIT;
			errors.push(Math.abs(roof - base - tags.height));
			extentErrors.push(Math.abs(box.max[1] * METERS_PER_UNIT - base - tags.height));
		}
		const extension = extendSkirt(vertices, firstVertex, box.min[1], groundMinMeters, METERS_PER_UNIT);
		if (extension > 0) lowered.push(extension);
		infos.push({
			...tags,
			firstVertex,
			vertexCount: vertices.length - firstVertex,
			bounds: vertexBounds(vertices, firstVertex),
		});
	}
	if (errors.length > 0) {
		const error = median(errors);
		console.log(
			`${location.id} roof height error median: ${error.toFixed(3)} m, full extent error median: ${median(extentErrors).toFixed(3)} m`,
		);
		if (error > 2) throw new Error(`Shibuya geometry failed acceptance limits in ${location.id}`);
	}
	const quantization = vertexBounds(vertices);
	const chunk: Chunk = {
		quantization,
		atlas: { file: "atlas.png", ...atlasSize },
		buildings: infos,
		binaries: { buildings: BUILDINGS_LAYOUT },
	};
	console.log(
		`${location.id}: ${vertices.length / 3} triangles (${triangleCounts.building} building, ${triangleCounts.furniture} furniture), atlas ${atlasWidth} × ${atlasHeight}`,
	);
	const { atlas } = await writeBuildingAtlas(atlasSize, publicBuild, sheets);
	const files = {
		"chunk.json": chunkJson(chunk),
		"buildings.bin": writeBuildings(vertices, quantization),
		"atlas.png": atlas,
		"ground.png": await groundPng(GRID, ground, location),
	};
	await mkdir(out, { recursive: true });
	await Promise.all(Object.entries(files).map(([name, bytes]) => writeFile(new URL(name, out), bytes)));
	return lowered;
}

const { values } = parseArgs({
	options: { density: { type: "string" }, "roof-density": { type: "string" }, public: { type: "boolean" } },
});
const density = values.density === undefined ? PIXELS_PER_METER : Number(values.density);
if (!Number.isFinite(density) || density <= 0) throw new Error("--density must be a positive number");
const roofDensity = values["roof-density"] === undefined ? ROOF_PIXELS_PER_METER : Number(values["roof-density"]);
if (!Number.isFinite(roofDensity) || roofDensity <= 0) throw new Error("--roof-density must be a positive number");
try {
	await build(density, roofDensity, values.public ?? false);
} catch (cause) {
	if (!(cause instanceof AtlasOverflow)) throw cause;
	throw new Error(
		`Cannot pack Shibuya models at ${density} wall and ${roofDensity} roof px/m into a 4096 × 4096 atlas. Lower --density or --roof-density.`,
		{
			cause,
		},
	);
}
