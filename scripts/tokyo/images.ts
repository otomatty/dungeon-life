import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { createRandom } from "../../src/client/game/random.ts";
import type { Vec3 } from "../../prototypes/shibuya/src/shared/geo.ts";
import type { GridSpec, Ground } from "../../prototypes/shibuya/src/shared/grid.ts";
import { packSheet } from "../../prototypes/shibuya/src/shared/pack.ts";
import type { Placement, Rectangle } from "../../prototypes/shibuya/src/shared/pack.ts";
import { quantizeBuilding } from "../../prototypes/shibuya/src/shared/palette.ts";
import { cross, dot, subtract } from "../../prototypes/shibuya/src/shared/planes.ts";
import type { Plane } from "../../prototypes/shibuya/src/shared/planes.ts";
import { RASTER_PADDING, rasterSize, rasterize } from "../../prototypes/shibuya/src/shared/raster.ts";
import type { RasterTriangle } from "../../prototypes/shibuya/src/shared/raster.ts";
import type { DecodedTriangle, Texture } from "./decode.ts";
import { TOKYO_CACHE_DIR } from "./fetch.ts";

export const GROUND_PIXELS_PER_METER = 4;
const ART = new URL("../../prototypes/shibuya/art/buildings/", import.meta.url);
const BARE_FACE_SIZE = 1 + 2 * RASTER_PADDING;
const BARE: Vec3 = [0x8a, 0x8f, 0x98];
const GROUND_COLORS: readonly Vec3[] = [
	[111, 112, 113],
	[64, 65, 69],
	[65, 66, 70],
	[154, 155, 154],
	[112, 124, 112],
];

function sampleTexture(image: Texture, u: number, v: number): Vec3 {
	const x = Math.min(image.width - 1, Math.max(0, Math.floor(u * image.width)));
	const y = Math.min(image.height - 1, Math.max(0, Math.floor(v * image.height)));
	const i = (y * image.width + x) * 3;
	return [image.data[i] ?? 0, image.data[i + 1] ?? 0, image.data[i + 2] ?? 0];
}

export function sourceDensity(plane: Plane<DecodedTriangle>): number | null {
	let surface = 0;
	let pixels = 0;
	for (const {
		positions: [a, b, c],
		texture,
	} of plane.triangles) {
		if (!texture) continue;
		const {
			image,
			uv: [ta, tb, tc],
		} = texture;
		const uvArea = Math.abs((tb[0] - ta[0]) * (tc[1] - ta[1]) - (tb[1] - ta[1]) * (tc[0] - ta[0])) / 2;
		pixels += uvArea * image.width * image.height;
		surface += Math.hypot(...cross(subtract(b, a), subtract(c, a))) / 2;
	}
	return pixels > 0 && surface > 0 ? Math.sqrt(pixels / surface) : null;
}

interface Face extends Placement {
	textured: boolean;
}

export interface BuildingLayout extends Rectangle {
	faces: Face[];
}

export function layoutBuilding(planes: readonly Plane<DecodedTriangle>[], density: number): BuildingLayout {
	const faces = planes.map((plane) => {
		const textured = plane.triangles.some(({ texture }) => texture !== null);
		const size = textured ? rasterSize(plane, density) : { width: BARE_FACE_SIZE, height: BARE_FACE_SIZE };
		return { ...size, textured };
	});
	const { width, height, placements } = packSheet(faces);
	const placed = faces.map(({ textured }, index) => {
		const rect = placements[index];
		if (!rect) throw new Error("Missing building face placement");
		return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, textured };
	});
	return { width, height, faces: placed };
}

function png(data: Uint8Array, width: number, height: number) {
	return sharp(data, { raw: { width, height, channels: 3 } })
		.png()
		.toBuffer();
}

function copyRect(target: Uint8Array, stride: number, rect: Placement, source: Uint8Array): void {
	for (let y = 0; y < rect.height; y++) {
		const start = y * rect.width * 3;
		const offset = ((rect.y + y) * stride + rect.x) * 3;
		target.set(source.subarray(start, start + rect.width * 3), offset);
	}
}

function facePixels(plane: Plane<DecodedTriangle>, density: number, textured: boolean): Uint8Array {
	if (!textured) return Uint8Array.from({ length: BARE_FACE_SIZE ** 2 * 3 }, (_, i) => BARE[i % 3] ?? 0);
	const point = (vertex: Vec3): readonly [number, number] => [dot(vertex, plane.u), dot(vertex, plane.v)];
	const triangles = plane.triangles.map(({ positions: [a, b, c], texture }): RasterTriangle => ({
		points: [point(a), point(b), point(c)],
		uv: texture?.uv ?? [
			[0, 0],
			[0, 0],
			[0, 0],
		],
		sample: texture ? (u, v) => sampleTexture(texture.image, u, v) : () => BARE,
	}));
	return rasterize(plane, density, triangles, BARE);
}

async function overridePixels(id: string, { width, height }: Rectangle, generated: Uint8Array) {
	let file: Uint8Array;
	try {
		file = await readFile(new URL(id + ".png", ART));
	} catch (error) {
		if (error instanceof Error && "code" in error && error.code === "ENOENT") return generated;
		throw error;
	}
	const image = sharp(file);
	const info = await image.metadata();
	if (info.format !== "png" || info.width !== width || info.height !== height) {
		throw new Error(
			`Building art ${id}.png must be a ${width} × ${height} PNG (got ${info.width} × ${info.height} ${info.format})`,
		);
	}
	return image.toColourspace("srgb").removeAlpha().raw().toBuffer();
}

export async function writeBuildingAtlas(
	size: number,
	density: number,
	buildings: readonly {
		id: string;
		planes: readonly Plane<DecodedTriangle>[];
		layout: BuildingLayout;
		rect: Placement;
	}[],
) {
	const dir = join(TOKYO_CACHE_DIR, "out", "buildings");
	await mkdir(dir, { recursive: true });
	const atlas = new Uint8Array(size * size * 3);
	const render = async ({ id, planes, layout, rect }: (typeof buildings)[number]) => {
		if (!/^[\w.-]+$/u.test(id)) throw new Error(`Invalid building filename: ${id}`);
		const { width, height, faces } = layout;
		const images = faces.map((face, index) => {
			const plane = planes[index];
			if (!plane) throw new Error("Missing building plane");
			return facePixels(plane, density, face.textured);
		});
		quantizeBuilding(
			images.filter((_, index) => faces[index]?.textured === true),
			faces.some(({ textured }) => !textured),
		);
		const sheet = new Uint8Array(width * height * 3);
		for (const [index, face] of faces.entries()) {
			const image = images[index];
			if (!image) throw new Error("Missing building face image");
			copyRect(sheet, width, face, image);
		}
		const generated = await png(sheet, width, height);
		const metadata = { id, pixelsPerMeter: density, width, height, padding: RASTER_PADDING, faces };
		await Promise.all([
			writeFile(join(dir, id + ".png"), generated),
			writeFile(join(dir, id + ".json"), JSON.stringify(metadata, null, "\t") + "\n"),
		]);
		copyRect(atlas, size, rect, await overridePixels(id, layout, sheet));
		return generated.length;
	};
	const buildingBytes = await Promise.all(buildings.map((building) => render(building)));
	return { atlas: await png(atlas, size, size), buildingBytes };
}

export function groundPng(grid: GridSpec, ground: Ground) {
	const density = GROUND_PIXELS_PER_METER;
	const width = grid.width * density;
	const height = grid.height * density;
	const pixels = new Uint8Array(width * height * 3);
	const random = createRandom(0);
	const kindAt = (x: number, y: number) =>
		x < 0 || y < 0 || x >= grid.width || y >= grid.height ? 0 : ground.kinds[y * grid.width + x];
	const roadAt = (x: number, y: number) => kindAt(x, y) === 1 || kindAt(x, y) === 2;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const row = Math.floor(y / density);
			const col = Math.floor(x / density);
			const kind = kindAt(col, row) ?? 0;
			const px = x % density;
			const py = y % density;
			const curb =
				kind === 3 &&
				((px === 0 && roadAt(col - 1, row)) ||
					(px === density - 1 && roadAt(col + 1, row)) ||
					(py === 0 && roadAt(col, row - 1)) ||
					(py === density - 1 && roadAt(col, row + 1)));
			const joint = kind === 3 && (px === 0 || py === 0);
			const base = GROUND_COLORS[kind] ?? [111, 112, 113];
			const noise = Math.floor(random() * 9) - 4;
			const delta = noise + (curb ? 35 : joint ? -18 : 0);
			pixels.set(
				base.map((value) => value + delta),
				(y * width + x) * 3,
			);
		}
	}
	return png(pixels, width, height);
}
