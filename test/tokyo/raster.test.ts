import { expect, it } from "vitest";
import type { Vec3 } from "../../prototypes/shibuya/src/shared/geo.ts";
import { rasterize } from "../../prototypes/shibuya/src/shared/raster.ts";
import type { RasterTriangle } from "../../prototypes/shibuya/src/shared/raster.ts";

const red: Vec3 = [240, 0, 0];
const blue: Vec3 = [0, 0, 240];
const bounds = { minU: 0, maxU: 4, minV: 0, maxV: 2 };
const sample = (u: number) => (u < 0.5 ? red : blue);
const stepped = (u: number) => (u < 0.55 ? red : blue);
const left: RasterTriangle = {
	points: [
		[0, 2],
		[4, 2],
		[0, 0],
	],
	uv: [
		[0, 0],
		[1, 0],
		[0, 1],
	],
	sample,
};
const right: RasterTriangle = {
	points: [
		[4, 2],
		[4, 0],
		[0, 0],
	],
	uv: [
		[1, 0],
		[1, 1],
		[0, 1],
	],
	sample,
};

const pixel = (pixels: Uint8Array, x: number, y: number, width: number) =>
	Array.from(pixels.subarray((y * width + x) * 3, (y * width + x + 1) * 3));

it("samples both triangles of a face and extends edge colors into the one-pixel border", () => {
	const pixels = rasterize(bounds, 1, [left, right], [0, 0, 0]);
	expect(pixels.length).toBe(6 * 4 * 3);
	for (let y = 0; y < 4; y++) {
		expect(Array.from({ length: 6 }, (_, x) => pixel(pixels, x, y, 6))).toEqual([red, red, red, blue, blue, blue]);
	}
});

it("averages nine samples even when their positions cross the shared triangle edge", () => {
	const pixels = rasterize(
		bounds,
		0.25,
		[
			{ ...left, sample: stepped },
			{ ...right, sample: stepped },
		],
		[0, 0, 0],
	);
	expect(pixel(pixels, 1, 1, 3)).toEqual([160, 0, 80]);
});

it("fills holes with the nearest painted pixel before extending the border", () => {
	const pixels = rasterize(bounds, 1, [left], [0, 0, 0]);
	expect(pixel(pixels, 3, 2, 6)).toEqual(blue);
	expect(pixel(pixels, 4, 2, 6)).toEqual(blue);
	expect(pixel(pixels, 5, 3, 6)).toEqual(blue);
	expect(pixel(pixels, 2, 2, 6)).toEqual(red);
});
