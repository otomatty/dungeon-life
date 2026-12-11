import type { Geodetic, Vec3 } from "./geo.ts";
import type { GridSpec, Ground } from "./grid.ts";

export interface BuildingInfo {
	id: string;
	kind: "building" | "furniture";
	name: string | null;
	usage: string | null;
	height: number | null;
	storeys: number | null;
	firstVertex: number;
	vertexCount: number;
	bounds: { min: Vec3; max: Vec3 };
}

export const BUILDINGS_LAYOUT = {
	file: "buildings.bin",
	byteOrder: "little-endian",
	strideBytes: 36,
	topology: "triangles",
	position: { type: "float32", components: 3, offset: 0 },
	normal: { type: "float32", components: 3, offset: 12 },
	uv: { type: "float32", components: 2, offset: 24, origin: "top-left" },
	building: { type: "uint32", offset: 32 },
} as const;

export const GROUND_LAYOUT = {
	file: "ground.bin",
	byteOrder: "little-endian",
	strideBytes: 6,
	order: "row-major, north to south, west to east",
	height: { type: "float32", offset: 0, unit: "meter above origin" },
	kind: { type: "uint8", offset: 4 },
	blocked: { type: "uint8", offset: 5 },
} as const;

export interface Chunk {
	version: 1;
	public?: true;
	origin: Geodetic;
	metersPerUnit: number;
	pixelsPerMeter: number;
	boundsMeters: { minEast: number; maxEast: number; minNorth: number; maxNorth: number };
	grid: GridSpec & { cellMeters: 1; pixelsPerMeter: number };
	atlas: { file: "atlas.png"; width: number; height: number };
	buildings: BuildingInfo[];
	binaries: { buildings: typeof BUILDINGS_LAYOUT; ground: typeof GROUND_LAYOUT };
}

export interface BuildingVertex {
	position: Vec3;
	normal: Vec3;
	uv: readonly [number, number];
	building: number;
}

export function writeBuildings(vertices: readonly BuildingVertex[]): Uint8Array {
	const { strideBytes, normal, uv, building } = BUILDINGS_LAYOUT;
	const view = new DataView(new ArrayBuffer(vertices.length * strideBytes));
	for (const [index, vertex] of vertices.entries()) {
		const start = index * strideBytes;
		for (const component of [0, 1, 2] as const) {
			view.setFloat32(start + component * 4, vertex.position[component], true);
			view.setFloat32(start + normal.offset + component * 4, vertex.normal[component], true);
		}
		view.setFloat32(start + uv.offset, vertex.uv[0], true);
		view.setFloat32(start + uv.offset + 4, vertex.uv[1], true);
		view.setUint32(start + building.offset, vertex.building, true);
	}
	return new Uint8Array(view.buffer);
}

export function readBuildings(bytes: Uint8Array): BuildingVertex[] {
	const { strideBytes, normal, uv, building } = BUILDINGS_LAYOUT;
	if (bytes.length % strideBytes !== 0) throw new Error("Invalid buildings length");
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const vector = (offset: number): Vec3 => [
		view.getFloat32(offset, true),
		view.getFloat32(offset + 4, true),
		view.getFloat32(offset + 8, true),
	];
	const vertices: BuildingVertex[] = [];
	for (let start = 0; start < bytes.length; start += strideBytes) {
		vertices.push({
			position: vector(start),
			normal: vector(start + normal.offset),
			uv: [view.getFloat32(start + uv.offset, true), view.getFloat32(start + uv.offset + 4, true)],
			building: view.getUint32(start + building.offset, true),
		});
	}
	return vertices;
}

export function writeGround({ heights, kinds, blocked }: Ground): Uint8Array {
	if (heights.length !== kinds.length || heights.length !== blocked.length) throw new Error("Invalid ground arrays");
	const { strideBytes, kind, blocked: collision } = GROUND_LAYOUT;
	const view = new DataView(new ArrayBuffer(heights.length * strideBytes));
	for (const [index, height] of heights.entries()) {
		const offset = index * strideBytes;
		view.setFloat32(offset, height, true);
		view.setUint8(offset + kind.offset, kinds[index] ?? 0);
		view.setUint8(offset + collision.offset, blocked[index] ?? 0);
	}
	return new Uint8Array(view.buffer);
}

export function readGround(bytes: Uint8Array, { width, height }: GridSpec): Ground {
	const count = width * height;
	const { strideBytes, kind, blocked: collision } = GROUND_LAYOUT;
	if (bytes.length !== count * strideBytes) throw new Error("Invalid ground length");
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const heights = new Float32Array(count);
	const kinds = new Uint8Array(count);
	const blocked = new Uint8Array(count);
	for (let index = 0; index < count; index++) {
		const offset = index * strideBytes;
		heights[index] = view.getFloat32(offset, true);
		kinds[index] = view.getUint8(offset + kind.offset);
		blocked[index] = view.getUint8(offset + collision.offset);
	}
	return { heights, kinds, blocked };
}
