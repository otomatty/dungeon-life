import { describe, expect, it } from "vite-plus/test";
import {
	coveredTiles,
	doorstepOf,
	EAVES,
	houseTopAt,
	isInside,
	JETTY,
	ROOF_PITCH,
	STOREY_HEIGHT,
	type HouseDef,
} from "../src/client/game/house.ts";

/** A plain cottage on tiles 10 to 12 across and 20 to 21 down, looking south. */
const cottage: HouseDef = {
	x: 11.5,
	z: 21,
	width: 3,
	depth: 2,
	turn: 0,
	storeys: 1,
	roof: "slate",
	ridge: "x",
	door: 1,
};
const keys = (house: HouseDef) =>
	coveredTiles(house)
		.map(({ tx, tz }) => `${tx},${tz}`)
		.toSorted();

describe("the tiles a house takes", () => {
	it("are exactly its footprint when it is not turned", () => {
		expect(keys(cottage)).toEqual(["10,20", "10,21", "11,20", "11,21", "12,20", "12,21"]);
	});

	it("are those of the footprint on its side after a quarter turn", () => {
		expect(keys({ ...cottage, x: 11, z: 21.5, turn: 90 })).toEqual([
			"10,20",
			"10,21",
			"10,22",
			"11,20",
			"11,21",
			"11,22",
		]);
	});

	it("cover every point well inside a turned house", () => {
		for (const turn of [-40, -16, 14, 33, 45]) {
			const house = { ...cottage, turn };
			const taken = new Set(keys(house));
			let open = 0;
			let inside = 0;
			for (let x = 8; x < 15; x += 0.05) {
				for (let z = 18; z < 24; z += 0.05) {
					if (!isInside(house, x, z)) continue;
					inside++;
					if (!taken.has(`${Math.floor(x)},${Math.floor(z)}`)) open++;
				}
			}
			// Only slivers at the corners stay open.
			expect(open / inside, `turned by ${turn}`).toBeLessThan(0.07);
		}
	});
});

describe("the doorstep", () => {
	it("lies in front of the door, whichever way the house looks", () => {
		expect(doorstepOf(cottage)).toEqual({ x: 11.5, z: 22.6 });
		expect(doorstepOf({ ...cottage, door: 0 })).toEqual({ x: 10.5, z: 22.6 });
		const east = doorstepOf({ ...cottage, turn: 90 });
		expect(east.x).toBeCloseTo(13.1);
		expect(east.z).toBeCloseTo(21);
	});

	it("is outside the walls", () => {
		for (const turn of [-40, 0, 33]) {
			const house = { ...cottage, turn };
			const { x, z } = doorstepOf(house);
			expect(isInside(house, x, z)).toBe(false);
		}
	});
});

describe("the height of a house", () => {
	it("is greatest along the ridge and falls towards the eaves", () => {
		const ridge = houseTopAt(cottage, 11.5, 21);
		expect(ridge).toBeCloseTo(STOREY_HEIGHT + Math.tan(ROOF_PITCH));
		expect(houseTopAt(cottage, 11.5, 22)).toBeCloseTo(STOREY_HEIGHT);
		// The eaves hang a little below the top of the wall.
		const eaves = houseTopAt(cottage, 11.5, 22 + EAVES - 0.01);
		expect(eaves).toBeGreaterThan(0);
		expect(eaves).toBeLessThan(STOREY_HEIGHT);
	});

	it("is nothing beyond the roof", () => {
		expect(houseTopAt(cottage, 11.5, 22 + EAVES + 0.01)).toBe(0);
		expect(houseTopAt(cottage, 8, 21)).toBe(0);
	});

	it("follows the ridge when that runs from front to back", () => {
		const house: HouseDef = { ...cottage, ridge: "z" };
		expect(houseTopAt(house, 11.5, 21.9)).toBeCloseTo(houseTopAt(house, 11.5, 20.1));
		expect(houseTopAt(house, 10.2, 21)).toBeLessThan(houseTopAt(house, 11.5, 21));
	});

	it("counts the upper floor, which sticks out a little", () => {
		const tall: HouseDef = { ...cottage, storeys: 2 };
		expect(houseTopAt(tall, 11.5, 21)).toBeCloseTo(STOREY_HEIGHT * 2 + (1 + JETTY) * Math.tan(ROOF_PITCH));
	});
});
