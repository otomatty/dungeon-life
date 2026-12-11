import { expect, it } from "vitest";
import { buildGround, isBlocked } from "../../prototypes/shibuya/src/shared/grid.ts";

it("rasterizes road heights, fills gaps and blocks even a corner covered by a building", () => {
	const grid = { minEast: 0, maxNorth: 2, width: 3, height: 2 };
	const ground = buildGround(
		grid,
		[
			{
				positions: [
					[0, 0, 0],
					[2, 0, 4],
					[0, 2, 0],
				],
				kind: 2,
			},
		],
		[
			[
				[2.8, 1.8, 5],
				[3.2, 1.8, 5],
				[2.8, 2.2, 5],
			],
		],
	);
	expect([...ground.kinds]).toEqual([2, 0, 0, 2, 2, 0]);
	expect([...ground.heights]).toEqual([1, 1, 1, 1, 3, 3]);
	expect([...ground.blocked]).toEqual([0, 0, 1, 0, 0, 0]);
	expect(isBlocked(grid, ground, 2.5, 1.5)).toBe(true);
	expect(isBlocked(grid, ground, -0.01, 1.5)).toBe(true);
	expect(isBlocked(grid, ground, 1.5, 0.5)).toBe(false);
});
