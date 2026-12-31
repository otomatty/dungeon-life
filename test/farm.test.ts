import { describe, expect, it } from "vite-plus/test";
import { Farm } from "../src/client/game/farm.ts";
import {
	canStandAt,
	HERO_HOUSE,
	MAP_DEPTH,
	MAP_WIDTH,
	moveWithCollision,
	plantValley,
	tileCenter,
	type Deco,
	type TilePos,
} from "../src/client/game/map.ts";
import { coveredTiles } from "../src/client/game/house.ts";
import { createRandom } from "../src/client/game/random.ts";
import { Wanderer } from "../src/client/game/wander.ts";
import type { Facing } from "../src/shared/save.ts";
import { forEachSeed } from "./seeds.ts";
import { VALLEY } from "./valley.ts";

const RADIUS = 0.28;

const wasteland: readonly TilePos[] = VALLEY.flatMap((row, tz) =>
	row.flatMap((tile, tx) => (tile.ground === "wild" && tile.deco !== null ? [{ tx, tz }] : [])),
);

/** The first tile of the wasteland on which this grows. */
function tileWith(deco: Deco): TilePos {
	const found = wasteland.find(({ tx, tz }) => VALLEY[tz]?.[tx]?.deco === deco);
	if (found === undefined) throw new Error(`荒れ地に ${deco} がありません。`);
	return found;
}

/** Works on a tile until nothing is left to do, and returns what that yielded. */
function clear(farm: Farm, { tx, tz }: TilePos): string[] {
	const yields: string[] = [];
	for (let material = farm.work(tx, tz); material !== null; material = farm.work(tx, tz)) yields.push(material);
	return yields;
}

/** Every tile that was never wasteland, row by row. */
function besidesWasteland(tiles: Farm["tiles"]) {
	return tiles.map((row, tz) => row.filter((_tile, tx) => VALLEY[tz]?.[tx]?.ground !== "wild"));
}

/** What the farm offers to someone who stands in the middle of a tile. */
function ahead(farm: Farm, { tx, tz }: TilePos, facing: Facing) {
	const { x, z } = tileCenter(tx, tz);
	return farm.jobAhead(x, z, facing);
}

describe("clearing a tile of the wasteland", () => {
	it.each(["weeds", "bramble", "bush"] as const)("takes one cut where only %s grow", (deco) => {
		const farm = new Farm(VALLEY);
		const spot = tileWith(deco);
		expect(farm.jobAt(spot.tx, spot.tz)).toBe("cut");
		expect(clear(farm, spot)).toEqual(["grass"]);
		expect(farm.tiles[spot.tz]?.[spot.tx]).toMatchObject({ ground: "cleared", deco: null });
		expect(farm.blocked[spot.tz]?.[spot.tx]).toBe(false);
	});

	it.each([
		["rock", "stone"],
		["stump", "wood"],
		["deadTree", "wood"],
	] as const)("leaves a %s standing after the cut, which then yields %s", (deco, material) => {
		const farm = new Farm(VALLEY);
		const { tx, tz } = tileWith(deco);
		expect(farm.work(tx, tz)).toBe("grass");
		expect(farm.tiles[tz]?.[tx]).toMatchObject({ ground: "cleared", deco });
		expect(farm.blocked[tz]?.[tx]).toBe(true);
		expect(farm.jobAt(tx, tz)).toBe("remove");
		expect(farm.work(tx, tz)).toBe(material);
		expect(farm.blocked[tz]?.[tx]).toBe(false);
		expect(farm.jobAt(tx, tz)).toBeNull();
		expect(farm.work(tx, tz)).toBeNull();
	});

	it("changes neither the other tiles nor the valley of the next game", () => {
		const farm = new Farm(VALLEY);
		const { tx, tz } = tileWith("weeds");
		farm.work(tx, tz);
		const changed = VALLEY.flatMap((row, z) =>
			row.flatMap((tile, x) => (tile.ground === farm.tiles[z]?.[x]?.ground ? [] : [{ tx: x, tz: z }])),
		);
		expect(changed).toEqual([{ tx, tz }]);
		expect(VALLEY[tz]?.[tx]).toMatchObject({ ground: "wild", deco: "weeds" });
	});

	it("is all there is to do: not on roads, in the woods, under the empty house or off the map", () => {
		const farm = new Farm(VALLEY);
		const worked = new Set(wasteland.map(({ tx, tz }) => `${tx},${tz}`));
		for (let tz = -1; tz <= MAP_DEPTH; tz++) {
			for (let tx = -1; tx <= MAP_WIDTH; tx++) {
				if (worked.has(`${tx},${tz}`)) continue;
				expect(farm.jobAt(tx, tz), `tile ${tx},${tz}`).toBeNull();
				expect(farm.work(tx, tz), `tile ${tx},${tz}`).toBeNull();
			}
		}
	});
});

describe("the work in front of the hero", () => {
	it("is on the next tile in the direction they face", () => {
		const farm = new Farm(VALLEY);
		// The road runs along the northern edge of the lower field.
		expect(ahead(farm, { tx: 48, tz: 24 }, "down")).toEqual({ tx: 48, tz: 25, job: "cut" });
		expect(ahead(farm, { tx: 48, tz: 24 }, "up")).toBeNull();
		expect(ahead(farm, { tx: 48, tz: 24 }, "left")).toBeNull();
		expect(ahead(farm, { tx: 48, tz: 24 }, "right")).toBeNull();
		farm.work(48, 25);
		expect(ahead(farm, { tx: 48, tz: 24 }, "down")).toEqual({ tx: 48, tz: 25, job: "remove" });
	});

	it("can be reached from wherever the hero is stopped by the wasteland", () => {
		const farm = new Farm(VALLEY);
		const start = tileCenter(48, 24);
		let spot = start;
		for (let i = 0; i < 60; i++) spot = moveWithCollision(spot.x, spot.z, 0, 0.05, RADIUS, farm.blocked);
		expect(spot.z).toBeGreaterThan(start.z);
		expect(farm.jobAhead(spot.x, spot.z, "down")).toMatchObject({ tx: 48, tz: 25 });
	});

	it("is out of reach over the edge of a terrace", () => {
		// The woods to the north lie one level above the wasteland.
		expect(VALLEY[13]?.[50]?.height).toBeGreaterThan(VALLEY[14]?.[50]?.height ?? 0);
		const farm = new Farm(VALLEY);
		expect(farm.jobAt(50, 14)).toBe("cut");
		expect(ahead(farm, { tx: 50, tz: 13 }, "down")).toBeNull();
	});
});

describe("the land the hero has opened", () => {
	it("can be walked on by the hero and by those who stroll about", () => {
		const farm = new Farm(VALLEY);
		const spot = { tx: 48, tz: 25 };
		const { x, z } = tileCenter(spot.tx, spot.tz);
		expect(canStandAt(x, z, RADIUS, farm.blocked)).toBe(false);
		clear(farm, spot);
		expect(canStandAt(x, z, RADIUS, farm.blocked)).toBe(true);
		expect(farm.isReachableAt(x, z)).toBe(true);
		const walker = new Wanderer({ x, z }, 0.2, createRandom(5), farm.blocked);
		const visited = new Set<string>();
		for (let i = 0; i < 400; i++) {
			walker.update(0.05, null);
			visited.add(`${walker.x},${walker.z}`);
			expect(canStandAt(walker.x, walker.z, RADIUS, farm.blocked)).toBe(true);
		}
		expect(visited.size).toBeGreaterThan(5);
	});

	it("is not within reach while it is cut off from every road", () => {
		const farm = new Farm(VALLEY);
		clear(farm, { tx: 55, tz: 28 });
		const { x, z } = tileCenter(55, 28);
		expect(canStandAt(x, z, RADIUS, farm.blocked)).toBe(true);
		expect(farm.isReachableAt(x, z)).toBe(false);
		expect(farm.isReachableAt(MAP_WIDTH, 0)).toBe(false);
	});

	it("leads up the hill for the windmill in every valley, once the way there is cleared", () => {
		const hill = tileCenter(62, 11);
		forEachSeed(50, (seed) => {
			const farm = new Farm(plantValley(seed));
			farm.tiles.forEach((row, tz) => {
				row.forEach((_tile, tx) => {
					clear(farm, { tx, tz });
				});
			});
			expect(farm.isReachableAt(hill.x, hill.z)).toBe(true);
		});
	});

	it("leads to the whole farm and up the hill for the windmill, once everything is cleared", () => {
		const farm = new Farm(VALLEY);
		const hill = tileCenter(62, 11);
		expect(farm.isReachableAt(hill.x, hill.z)).toBe(false);
		for (const spot of wasteland) expect(clear(farm, spot)[0]).toBe("grass");
		expect(farm.isReachableAt(hill.x, hill.z)).toBe(true);
		for (const { tx, tz } of coveredTiles(HERO_HOUSE)) expect(farm.blocked[tz]?.[tx], `${tx},${tz}`).toBe(true);
	});
});

describe("the drawing of the cleared land in a save", () => {
	it("is empty while nothing has been done", () => {
		expect(new Farm(VALLEY).draw()).toEqual([]);
	});

	it("shows which tiles are cut and which are open, and nothing after them", () => {
		const farm = new Farm(VALLEY);
		farm.work(48, 25);
		clear(farm, { tx: 46, tz: 25 });
		const drawing = farm.draw();
		expect(drawing).toHaveLength(26);
		expect(drawing.slice(0, 25).every((row) => row === "")).toBe(true);
		expect(drawing[25]).toBe(`${".".repeat(46)}o.c`);
	});

	it("brings back the same land", () => {
		const farm = new Farm(VALLEY);
		wasteland.forEach((spot, index) => {
			if (index % 3 === 0) farm.work(spot.tx, spot.tz);
			if (index % 3 === 1) clear(farm, spot);
		});
		const again = new Farm(VALLEY);
		again.restore(farm.draw());
		expect(again.tiles).toEqual(farm.tiles);
		expect(again.blocked).toEqual(farm.blocked);
	});

	it("is passed over where it does not fit the valley", () => {
		const farm = new Farm(VALLEY);
		const weeds = tileWith("weeds");
		const rows = Array.from({ length: MAP_DEPTH + 5 }, () => "o".repeat(MAP_WIDTH + 5));
		rows[weeds.tz] = `${".".repeat(weeds.tx)}c`;
		farm.restore(rows);
		// Weeds that were cut leave nothing standing.
		expect(farm.tiles[weeds.tz]?.[weeds.tx]).toMatchObject({ ground: "cleared", deco: null });
		expect(besidesWasteland(farm.tiles)).toEqual(besidesWasteland(VALLEY));
	});
});
