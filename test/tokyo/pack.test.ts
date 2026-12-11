import { expect, it } from "vitest";
import { packAtlas } from "../../prototypes/shibuya/src/shared/pack.ts";

it("chooses the smallest shelf atlas and returns rectangles in input order", () => {
	const input = [
		{ width: 500, height: 300 },
		{ width: 1025, height: 900 },
		{ width: 950, height: 750 },
	];
	const { size, placements } = packAtlas(input);
	expect(size).toBe(2048);
	for (const [index, rect] of placements.entries()) {
		expect(rect).toMatchObject(input[index] ?? {});
		expect(rect.x).toBeGreaterThanOrEqual(0);
		expect(rect.y).toBeGreaterThanOrEqual(0);
		expect(rect.x + rect.width).toBeLessThanOrEqual(size);
		expect(rect.y + rect.height).toBeLessThanOrEqual(size);
		for (const other of placements.slice(index + 1)) {
			expect(
				rect.x + rect.width <= other.x ||
					other.x + other.width <= rect.x ||
					rect.y + rect.height <= other.y ||
					other.y + other.height <= rect.y,
			).toBe(true);
		}
	}
	expect(packAtlas([{ width: 4, height: 5 }]).size).toBe(1024);
});

it("fails when the rectangles do not fit in a 4096 square", () => {
	expect(() =>
		packAtlas([
			{ width: 4096, height: 4096 },
			{ width: 1, height: 1 },
		]),
	).toThrow("do not fit");
});
