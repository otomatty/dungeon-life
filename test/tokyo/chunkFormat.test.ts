import { expect, it } from "vitest";
import {
	readBuildings,
	readGround,
	writeBuildings,
	writeGround,
} from "../../prototypes/shibuya/src/shared/chunkFormat.ts";
import type { BuildingVertex } from "../../prototypes/shibuya/src/shared/chunkFormat.ts";

it("round-trips building vertices and stores the building number as little-endian uint32", () => {
	const vertices: BuildingVertex[] = [
		{ position: [-0.5, 3, 8], normal: [0, 1, 0], uv: [0.25, 0.75], building: 0x01020304 },
		{ position: [2, 3, 8], normal: [0, -1, 0], uv: [0.5, 0.125], building: 5 },
	];
	const bytes = writeBuildings(vertices);
	expect(bytes.subarray(32, 36)).toEqual(Uint8Array.of(4, 3, 2, 1));
	expect(readBuildings(bytes)).toEqual(vertices);
	expect(() => readBuildings(bytes.subarray(1))).toThrow("Invalid buildings length");
});

it("round-trips ground height, kind and collision grids", () => {
	const grid = { minEast: -1, maxNorth: 1, width: 2, height: 1 };
	const ground = { heights: Float32Array.of(-0.75, 2), kinds: Uint8Array.of(3, 4), blocked: Uint8Array.of(0, 1) };
	const bytes = writeGround(ground);
	expect(bytes.byteLength).toBe(12);
	expect(readGround(bytes, grid)).toEqual(ground);
	expect(() => readGround(bytes.subarray(1), grid)).toThrow("Invalid ground length");
});
