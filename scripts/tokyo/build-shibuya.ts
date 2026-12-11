import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
	BUILDINGS_LAYOUT,
	GROUND_LAYOUT,
	writeBuildings,
	writeGround,
} from "../../prototypes/shibuya/src/shared/chunkFormat.ts";
import type { BuildingInfo, BuildingVertex, Chunk } from "../../prototypes/shibuya/src/shared/chunkFormat.ts";
import { METERS_PER_UNIT, enuFrame, enuToGame } from "../../prototypes/shibuya/src/shared/geo.ts";
import type { Triangle, Vec3 } from "../../prototypes/shibuya/src/shared/geo.ts";
import { buildGround, sampleTriangle } from "../../prototypes/shibuya/src/shared/grid.ts";
import type { RoadTriangle } from "../../prototypes/shibuya/src/shared/grid.ts";
import { AtlasOverflow, packAtlas } from "../../prototypes/shibuya/src/shared/pack.ts";
import { RASTER_PADDING } from "../../prototypes/shibuya/src/shared/raster.ts";
import { cross, dot, groupPlanes, normalize, subtract } from "../../prototypes/shibuya/src/shared/planes.ts";
import { parseRights } from "../../prototypes/shibuya/src/shared/rights.ts";
import { column, decodedTiles } from "./decode.ts";
import type { DecodedTriangle } from "./decode.ts";
import { CENTER, DATASETS, RADIUS, tiles } from "./fetch.ts";
import { GROUND_PIXELS_PER_METER, groundPng, layoutBuilding, sourceDensity, writeBuildingAtlas } from "./images.ts";

const OUT = new URL("../../prototypes/shibuya/public/chunk/", import.meta.url);
const PUBLIC_OUT = new URL("../../prototypes/shibuya/public/chunk-public/", import.meta.url);
const RIGHTS = new URL("../../prototypes/shibuya/art/rights.json", import.meta.url);
const PIXELS_PER_METER = 4;
const ROOF_PIXELS_PER_METER = 2;
const PREVIOUS_ATLAS_SIZE = 4096;
const GRID = { minEast: -RADIUS, maxNorth: RADIUS, width: RADIUS * 2, height: RADIUS * 2 };
const ROAD_KINDS = new Map<unknown, number>([
	["車道部", 1],
	["車道交差部", 2],
	["歩道部", 3],
	["島", 4],
]);

function median(values: number[]): number {
	values.sort((a, b) => a - b);
	const index = Math.floor(values.length / 2);
	const middle = values[index];
	if (middle === undefined) throw new Error("Cannot compute median of an empty sample");
	return values.length % 2 === 0 ? ((values[index - 1] ?? middle) + middle) / 2 : middle;
}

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

function containsCentroid(triangles: readonly DecodedTriangle[]): boolean {
	let area = 0;
	let east = 0;
	let north = 0;
	for (const {
		positions: [a, b, c],
	} of triangles) {
		const weight = Math.hypot(...cross(subtract(b, a), subtract(c, a)));
		east += (weight * (a[0] + b[0] + c[0])) / 3;
		north += (weight * (a[1] + b[1] + c[1])) / 3;
		area += weight;
	}
	return area > 0 && Math.abs(east / area) <= RADIUS && Math.abs(north / area) <= RADIUS;
}

function bounds(vertices: readonly BuildingVertex[], start: number): BuildingInfo["bounds"] {
	const min: [number, number, number] = [Infinity, Infinity, Infinity];
	const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
	for (let i = start; i < vertices.length; i++) {
		const vertex = vertices[i];
		if (!vertex) throw new Error("Missing building vertex");
		for (const axis of [0, 1, 2] as const) {
			min[axis] = Math.min(min[axis], vertex.position[axis]);
			max[axis] = Math.max(max[axis], vertex.position[axis]);
		}
	}
	return { min, max };
}

type BuildingTags = Pick<BuildingInfo, "id" | "kind" | "name" | "usage" | "height" | "storeys">;

async function loadBuildings(origin: Chunk["origin"], dataset: "bldg_lod2" | "frn_lod3", kind: BuildingInfo["kind"]) {
	const buildings = new Map<string, { tags: BuildingTags; triangles: DecodedTriangle[] }>();
	for await (const { features, batch, binary } of decodedTiles(tiles(dataset), enuFrame(origin))) {
		for (const [row, triangles] of features) {
			const attr = (key: string) => column(batch, binary, key, row);
			const id = attr("gml_id");
			if (typeof id !== "string" || id.length === 0) throw new Error("Missing building gml_id");
			if (buildings.has(id) || !containsCentroid(triangles)) continue;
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

function gpuSize(width: number, height: number): string {
	return `${width} × ${height}, ${(width * height * 4) / 1024 ** 2} MiB GPU (RGBA8)`;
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
	const grouped = [...buildings.values(), ...furniture.values()].map(({ tags, triangles }) => {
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
		return { tags, planes, generic: publicBuild && status === "unreviewed" };
	});
	const {
		sourceLayouts,
		layouts,
		placements,
		width: atlasWidth,
		height: atlasHeight,
	} = atlasLayout(grouped, density, roofDensity);
	const atlasSize = { width: atlasWidth, height: atlasHeight };
	const sheets = grouped.map(({ tags, planes, generic }, index) => {
		const layout = layouts[index];
		const sourceLayout = sourceLayouts[index];
		const rect = placements[index];
		if (!layout || !sourceLayout || !rect) throw new Error(`Missing atlas placement for ${tags.id}`);
		return { tags, id: tags.id, kind: tags.kind, planes, layout, sourceLayout, rect, generic };
	});
	const vertices: BuildingVertex[] = [];
	const infos: BuildingInfo[] = [];
	const collision: Triangle[] = [];
	const densities = [];
	const errors = [];
	const extentErrors = [];
	const triangleCounts = { building: 0, furniture: 0 };
	let longest = 0;
	for (const { tags, planes: buildingPlanes, layout, rect } of sheets) {
		if (buildingPlanes.length === 0) throw new Error(`Building has no faces: ${tags.id}`);
		const firstVertex = vertices.length;
		let roofArea = 0;
		let roofIntegral = 0;
		for (const [index, plane] of buildingPlanes.entries()) {
			const face = layout.faces[index];
			if (!face) throw new Error("Missing atlas face placement");
			if (tags.kind === "building" && plane.v[2] === 1) {
				const wallDensity = sourceDensity(plane);
				if (wallDensity !== null) densities.push(wallDensity);
			}
			triangleCounts[tags.kind] += plane.triangles.length;
			for (const { positions, normals } of plane.triangles) {
				if (tags.kind === "building") collision.push(positions);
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
					longest = Math.max(longest, Math.hypot(...point));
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
		const box = bounds(vertices, firstVertex);
		if (tags.height !== null) {
			const base = box.min[1] * METERS_PER_UNIT;
			// Compare the reported height with the mean level of the upward-facing surfaces.
			// Keep full extents separate so rooftop structures still contribute to the bounds.
			const roof = roofArea > 0 ? roofIntegral / roofArea : box.max[1] * METERS_PER_UNIT;
			errors.push(Math.abs(roof - base - tags.height));
			extentErrors.push(Math.abs(box.max[1] * METERS_PER_UNIT - base - tags.height));
		}
		infos.push({ ...tags, firstVertex, vertexCount: vertices.length - firstVertex, bounds: box });
	}
	const error = median(errors);
	console.log(`Mean roof height error median: ${error.toFixed(3)} m (${errors.length}/${buildings.size} buildings)`);
	console.log(`Full vertical extent error median: ${median(extentErrors).toFixed(3)} m`);
	console.log(`Farthest model vertex (3D): ${longest.toFixed(3)} m`);
	if (error > 2 || longest > 400) throw new Error("Shibuya geometry failed acceptance limits");
	const shift = ([east, north, up]: Vec3): Vec3 => [east, north, up - origin.height];
	const ground = buildGround(
		GRID,
		roads.map(({ positions: [a, b, c], kind }) => ({
			positions: [shift(a), shift(b), shift(c)],
			kind,
		})),
		collision,
	);
	const chunk: Chunk = {
		version: 1,
		...(publicBuild ? { public: true } : {}),
		origin,
		metersPerUnit: METERS_PER_UNIT,
		pixelsPerMeter: density,
		boundsMeters: { minEast: -RADIUS, maxEast: RADIUS, minNorth: -RADIUS, maxNorth: RADIUS },
		grid: { ...GRID, cellMeters: 1, pixelsPerMeter: GROUND_PIXELS_PER_METER },
		atlas: { file: "atlas.png", ...atlasSize },
		buildings: infos,
		binaries: { buildings: BUILDINGS_LAYOUT, ground: GROUND_LAYOUT },
	};
	const used = placements.reduce((sum, { width, height }) => sum + width * height, 0);
	const faceCount = layouts.reduce((sum, { faces }) => sum + faces.length, 0);
	const faceArea = layouts.reduce(
		(sum, { faces }) => sum + faces.reduce((area, { width, height }) => area + width * height, 0),
		0,
	);
	console.log(
		`${buildings.size} buildings (${triangleCounts.building} triangles), ${furniture.size} furniture (${triangleCounts.furniture} triangles), ${vertices.length / 3} model triangles, ${roads.length} source road triangles, ${faceCount} faces`,
	);
	console.log(
		`Building rights: ${rightsCounts.reviewed} reviewed, ${rightsCounts.licensed} licensed, ${rightsCounts.unreviewed} unreviewed`,
	);
	console.log(`Atlas before: ${gpuSize(PREVIOUS_ATLAS_SIZE, PREVIOUS_ATLAS_SIZE)}`);
	console.log(
		`Atlas now: ${gpuSize(atlasWidth, atlasHeight)}, ${((used * 100) / (atlasWidth * atlasHeight)).toFixed(2)}% occupied by sheets, ${((faceArea * 100) / (atlasWidth * atlasHeight)).toFixed(2)}% by face rectangles`,
	);
	for (const estimate of [2, 4, 8]) {
		try {
			const estimated = estimate === density ? atlasSize : atlasLayout(grouped, estimate, roofDensity);
			console.log(`Atlas estimate at ${estimate} wall px/m: ${estimated.width} × ${estimated.height}`);
		} catch (cause) {
			if (!(cause instanceof AtlasOverflow)) throw cause;
			console.log(`Atlas estimate at ${estimate} px/m: exceeds 4096 × 4096`);
		}
	}
	console.log(
		`Source wall density median: ${densities.length === 0 ? "unavailable" : median(densities).toFixed(2) + " px/m"} (${densities.length} faces)`,
	);
	const { atlas, buildingBytes } = await writeBuildingAtlas(atlasSize, publicBuild, sheets);
	const areas = layouts.map(({ width, height }) => width * height);
	console.log(`Building sheet area: median ${median(areas)} px, maximum ${Math.max(...areas)} px`);
	if (!publicBuild) {
		console.log(
			`Generated building PNG size: median ${median(buildingBytes)} bytes, maximum ${Math.max(...buildingBytes)} bytes`,
		);
	}
	const files = {
		"chunk.json": chunkJson(chunk),
		"buildings.bin": writeBuildings(vertices),
		"ground.bin": writeGround(ground),
		"atlas.png": atlas,
		"ground.png": await groundPng(GRID, ground),
		"ATTRIBUTION.md": attribution(),
	};
	const out = publicBuild ? PUBLIC_OUT : OUT;
	await mkdir(fileURLToPath(out), { recursive: true });
	const entries = Object.entries(files);
	await Promise.all(entries.map(([name, bytes]) => writeFile(new URL(name, out), bytes)));
	for (const [name, bytes] of entries) {
		console.log(`${name}: ${typeof bytes === "string" ? Buffer.byteLength(bytes) : bytes.length} bytes`);
	}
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
