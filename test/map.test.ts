import { REACH } from "../src/client/game/signs.ts";
import { describe, expect, it } from "vite-plus/test";
import { CONVERSATIONS } from "../src/client/game/content.ts";
import { createRandom } from "../src/client/game/random.ts";
import { Wanderer } from "../src/client/game/wander.ts";
import { coveredTiles, doorstepOf, isInside, type HouseDef } from "../src/client/game/house.ts";
import {
	blockedTiles,
	bumpsIntoResident,
	CAMPFIRE,
	canStandAt,
	DUNGEON_ENTRANCE,
	groundHeight,
	heightAt,
	HERO_HOUSE,
	HOUSES,
	isBlockedAt,
	LAMPS,
	LAND,
	LEVEL_HEIGHT,
	MAP_DEPTH,
	MAP_WIDTH,
	MARKET_ROAD_END,
	moveWithCollision,
	NPCS,
	plantValley,
	PLAYER_START,
	PROPS,
	reachableTiles,
	readLand,
	SCENERY_MARGIN,
	sceneryAt,
	STEP_HEIGHT,
	STORES,
	tileCenter,
	type Ground,
	type Tile,
	type TilePos,
	type Valley,
} from "../src/client/game/map.ts";
import { GROUND_DRAWING, LEVEL_DRAWING } from "../src/client/game/valley.ts";
import { forEachSeed } from "./seeds.ts";
import { bodyAt, hiddenShare, tallPlants } from "./sight.ts";
import { BLOCKED, VALLEY } from "./valley.ts";

const RADIUS = 0.28;
const SIDES = [
	[1, 0],
	[-1, 0],
	[0, 1],
	[0, -1],
] as const;

/** Walks in a straight line in small steps, as the game does frame by frame. */
function walk(from: { x: number; z: number }, dx: number, dz: number, steps: number): { x: number; z: number } {
	let spot = from;
	for (let i = 0; i < steps; i++) spot = moveWithCollision(spot.x, spot.z, dx, dz, RADIUS, BLOCKED);
	return spot;
}

/** The level of the terrace under a tile. */
const levelAt = (tx: number, tz: number) => Math.round(groundHeight(tx, tz) / LEVEL_HEIGHT);

/** Every tile of the valley that lies on one of these kinds of ground. */
const tilesOf = (...kinds: readonly Ground[]): TilePos[] =>
	LAND.flatMap((row, tz) => row.flatMap((tile, tx) => (kinds.includes(tile.ground) ? [{ tx, tz }] : [])));

const doorstepTile = (house: HouseDef): TilePos => {
	const { x, z } = doorstepOf(house);
	return { tx: Math.floor(x), tz: Math.floor(z) };
};

/** Where the hero can walk before they have cleared anything. */
const REACHED = reachableTiles(VALLEY, BLOCKED);
const reachable = ({ tx, tz }: TilePos) => REACHED[tz]?.[tx] === true;

/** Checks that the hero can walk to everyone and everything, for one way the plants may have grown. */
function expectEverythingInReach(tiles: Valley) {
	const reached = reachableTiles(tiles, blockedTiles(tiles));
	const beside = ({ tx, tz }: TilePos) => SIDES.some(([dx, dz]) => reached[tz + dz]?.[tx + dx] === true);
	for (const npc of NPCS) expect(beside(npc), npc.id).toBe(true);
	expect(beside(CAMPFIRE), "campfire").toBe(true);
	for (const store of STORES) expect(beside(store), store.id).toBe(true);
	// The low camera shows the way in from the south, and the end-to-end tests come from the west.
	expect(reached[DUNGEON_ENTRANCE.tz + 1]?.[DUNGEON_ENTRANCE.tx], "dungeon").toBe(true);
	expect(reached[DUNGEON_ENTRANCE.tz]?.[DUNGEON_ENTRANCE.tx - 1], "dungeon").toBe(true);
	expect(reached[MARKET_ROAD_END.tz]?.[MARKET_ROAD_END.tx], "road to the market").toBe(true);
	for (const house of HOUSES) {
		const { tx, tz } = doorstepTile(house);
		expect(reached[tz]?.[tx], `door of the house at ${house.x},${house.z}`).toBe(true);
	}
}

describe("the campfire", () => {
	it("is the only thing within reach of those who stand beside it, or they could not rest", () => {
		const nearest = SIDES.flatMap(([dx, dz]) =>
			STORES.map(({ tx, tz }) => Math.hypot(tx - CAMPFIRE.tx - dx, tz - CAMPFIRE.tz - dz)),
		);
		expect(Math.min(...nearest)).toBeGreaterThan(REACH);
	});
});

describe("reading the drawings", () => {
	it("turns every character into a tile", () => {
		const tiles = readLand([".,=:", "~BA^", "<>.."], ["0123", "1112", "0a00"]);
		expect(tiles[0]?.map((tile) => tile.ground)).toEqual(["grass", "wild", "path", "stone"]);
		expect(tiles[1]?.map((tile) => tile.ground)).toEqual(["water", "planks", "cliff", "stairs"]);
		expect(tiles[1]?.[3]?.climbs).toBe("north");
		expect(tiles[2]?.slice(0, 2).map((tile) => tile.climbs)).toEqual(["west", "east"]);
		expect(tiles[0]?.[3]?.height).toBeCloseTo(3 * LEVEL_HEIGHT);
		expect(tiles[2]?.[1]?.height).toBeCloseTo(10 * LEVEL_HEIGHT);
	});

	it("says where a drawing cannot be read", () => {
		expect(() => readLand([".?"], ["00"])).toThrow("(1, 0)");
		expect(() => readLand([".."], ["0"])).toThrow("(1, 0)");
		expect(() => readLand(["."], [])).toThrow("(0, 0)");
	});
});

describe("the land", () => {
	it("is a full rectangle, 75 tiles by 40", () => {
		expect([MAP_WIDTH, MAP_DEPTH]).toEqual([75, 40]);
		for (const drawing of [GROUND_DRAWING, LEVEL_DRAWING]) {
			expect(drawing).toHaveLength(MAP_DEPTH);
			for (const row of drawing) expect(row).toHaveLength(MAP_WIDTH);
		}
	});

	it("climbs away from the camera, from the lake to the hilltop and the cliffs", () => {
		// Lower street, plaza, upper street and hilltop.
		expect([32, 24, 14, 8].map((tz) => levelAt(30, tz))).toEqual([1, 2, 4, 6]);
		expect(levelAt(17, 22), "west hill").toBe(3);
		// The cliffs behind the village stand higher than any roof.
		expect(groundHeight(20, 0) - groundHeight(20, 8)).toBeGreaterThan(4);
	});

	it("has one level plain by the river for the farm", () => {
		const farm = tilesOf("wild");
		expect(farm.length).toBeGreaterThan(400);
		for (const { tx, tz } of farm) expect(levelAt(tx, tz), `tile ${tx},${tz}`).toBe(1);
	});

	it("keeps the river below its banks", () => {
		for (const { tx, tz } of tilesOf("water", "planks")) {
			for (const [dx, dz] of SIDES) {
				const bank = LAND[tz + dz]?.[tx + dx];
				if (bank === undefined || bank.ground === "water" || bank.ground === "planks") continue;
				expect(bank.height, `bank at ${tx + dx},${tz + dz}`).toBeGreaterThanOrEqual(groundHeight(tx, tz));
			}
		}
	});

	it("lets the river only ever fall towards the lake, one step beside the place for the water mill", () => {
		const levels = LAND.map((row, tz) => {
			const tx = row.findIndex((tile) => tile.ground === "water" || (tile.ground === "planks" && tz < 30));
			return tx === -1 ? null : levelAt(tx, tz);
		}).filter((level) => level !== null);
		expect(levels).toHaveLength(MAP_DEPTH);
		expect(levels.toSorted((a, b) => b - a)).toEqual(levels);
		expect((levels[17] ?? 0) - (levels[18] ?? 0)).toBe(1);
	});

	it("joins two terraces with every flight of stairs", () => {
		const ways = { north: [0, -1], east: [1, 0], west: [-1, 0] } as const;
		const stairs = tilesOf("stairs");
		expect(stairs.length).toBeGreaterThan(20);
		for (const { tx, tz } of stairs) {
			const climbs = LAND[tz]?.[tx]?.climbs ?? null;
			expect(climbs, `stairs at ${tx},${tz}`).not.toBeNull();
			const [dx, dz] = ways[climbs ?? "north"];
			expect(levelAt(tx + dx, tz + dz), `top of ${tx},${tz}`).toBe(levelAt(tx, tz) + 1);
			const foot = LAND[tz - dz]?.[tx - dx];
			// Below a flight there is level ground, or the top of the next flight down.
			const step = foot?.climbs === climbs ? 1 : 0;
			expect(levelAt(tx - dx, tz - dz) + step, `foot of ${tx},${tz}`).toBe(levelAt(tx, tz));
		}
	});

	it("goes on past its edges as it was there, for the view only", () => {
		expect(sceneryAt(3, 5)).toBe(LAND[5]?.[3]);
		expect(sceneryAt(-SCENERY_MARGIN, 23)).toBe(LAND[23]?.[0]);
		expect(sceneryAt(MAP_WIDTH + 5, MAP_DEPTH + 5)).toBe(LAND[MAP_DEPTH - 1]?.[MAP_WIDTH - 1]);
		expect(isBlockedAt(tileCenter(MAP_WIDTH, 23).x, tileCenter(MAP_WIDTH, 23).z, BLOCKED)).toBe(true);
	});
});

describe("what stands in the valley", () => {
	it("is on open ground, with a tile of its own", () => {
		const still = [...LAMPS, ...PROPS, ...STORES, ...NPCS, CAMPFIRE, DUNGEON_ENTRANCE];
		for (const { tx, tz } of still) {
			const tile = VALLEY[tz]?.[tx];
			expect(["grass", "path", "stone", "planks"], `tile ${tx},${tz}`).toContain(tile?.ground);
			expect(tile?.deco, `tile ${tx},${tz}`).toBeNull();
		}
		const taken = [...still, ...HOUSES.flatMap((house) => coveredTiles(house))].map(({ tx, tz }) => `${tx},${tz}`);
		expect(new Set(taken).size).toBe(taken.length);
	});

	it("starts with six houses in the village and an empty one across the river", () => {
		const river = 42;
		expect(HOUSES.filter((house) => house.x < river)).toHaveLength(6);
		expect(HOUSES.filter((house) => house.x > river)).toEqual([HERO_HOUSE]);
		expect(HERO_HOUSE.vacant).toBe(true);
	});

	it("keeps every house on level ground, away from the roads, with its door towards the camera", () => {
		for (const house of HOUSES) {
			const level = levelAt(Math.floor(house.x), Math.floor(house.z));
			for (const { tx, tz } of coveredTiles(house)) {
				expect(["grass", "wild"], `tile ${tx},${tz}`).toContain(LAND[tz]?.[tx]?.ground);
				expect(levelAt(tx, tz), `tile ${tx},${tz}`).toBe(level);
				expect(VALLEY[tz]?.[tx]?.deco, `tile ${tx},${tz}`).toBeNull();
			}
			expect(Math.abs(house.turn)).toBeLessThanOrEqual(33);
		}
	});

	it("gives every character something to say", () => {
		for (const npc of NPCS) expect(CONVERSATIONS[npc.id], npc.id).toBeDefined();
	});

	it("starts the player somewhere walkable, at the door of the empty house", () => {
		expect(canStandAt(PLAYER_START.x, PLAYER_START.z, RADIUS, BLOCKED)).toBe(true);
		const door = doorstepOf(HERO_HOUSE);
		const start = { x: PLAYER_START.x + MAP_WIDTH / 2, z: PLAYER_START.z + MAP_DEPTH / 2 };
		expect(Math.hypot(start.x - door.x, start.z - door.z)).toBeLessThan(2);
	});
});

describe("the plants", () => {
	it("grow the same way for the same seed, and differently for another", () => {
		expect(plantValley(7)).toEqual(plantValley(7));
		expect(plantValley(7)).not.toEqual(plantValley(8));
	});

	it("leave the land itself alone, whatever the seed", () => {
		const bare = readLand(GROUND_DRAWING, LEVEL_DRAWING);
		forEachSeed(20, (seed) => {
			expect(plantValley(seed).map((row) => row.map((tile) => ({ ...tile, deco: null })))).toEqual(bare);
		});
	});

	it("never get in the way, whatever the seed", () => {
		forEachSeed(100, (seed) => {
			const tiles = plantValley(seed);
			for (const { tx, tz } of tilesOf("path", "stone", "stairs", "planks")) expect(tiles[tz]?.[tx]?.deco).toBeNull();
			expectEverythingInReach(tiles);
		});
	});

	it("overgrow the wasteland completely, except where the empty house stands", () => {
		const house = new Set([...coveredTiles(HERO_HOUSE), doorstepTile(HERO_HOUSE)].map(({ tx, tz }) => `${tx},${tz}`));
		const wild = tilesOf("wild").filter(({ tx, tz }) => !house.has(`${tx},${tz}`));
		for (const { tx, tz } of wild) expect(VALLEY[tz]?.[tx]?.deco, `tile ${tx},${tz}`).not.toBeNull();
		const kinds = new Set(wild.map(({ tx, tz }) => VALLEY[tz]?.[tx]?.deco));
		for (const kind of ["bramble", "weeds", "stump", "rock", "deadTree"] as const) expect(kinds).toContain(kind);
	});
});

describe("where the hero can walk", () => {
	it("is to everyone and everything", () => {
		expect(() => {
			expectEverythingInReach(VALLEY);
		}).not.toThrow();
	});

	it("is along every road, but nowhere in the wasteland, nor up the steps to the windmill hill", () => {
		const taken = new Set([CAMPFIRE, DUNGEON_ENTRANCE].map(({ tx, tz }) => `${tx},${tz}`));
		for (const spot of tilesOf("path", "stone", "planks").filter(({ tx, tz }) => !taken.has(`${tx},${tz}`))) {
			expect(reachable(spot), `road at ${spot.tx},${spot.tz}`).toBe(true);
		}
		for (const spot of tilesOf("stairs")) expect(reachable(spot), `stairs at ${spot.tx},${spot.tz}`).toBe(spot.tx < 60);
		for (const spot of tilesOf("wild")) expect(reachable(spot), `wasteland at ${spot.tx},${spot.tz}`).toBe(false);
	});

	it("grows to the whole farm and the hill for the windmill once the wasteland is cleared", () => {
		const cleared = VALLEY.map((row) =>
			row.map((tile): Tile => (tile.ground === "wild" ? { ...tile, ground: "grass", deco: null } : tile)),
		);
		const reached = reachableTiles(cleared, blockedTiles(cleared));
		const underHouse = new Set(coveredTiles(HERO_HOUSE).map(({ tx, tz }) => `${tx},${tz}`));
		for (const { tx, tz } of tilesOf("wild").filter((spot) => spot.tz <= 33)) {
			expect(reached[tz]?.[tx], `farm at ${tx},${tz}`).toBe(!underHouse.has(`${tx},${tz}`));
		}
		expect(reached[11]?.[62]).toBe(true);
		expect(levelAt(62, 11)).toBe(4);
	});

	it("is never inside the walls of a house", () => {
		for (const house of HOUSES) {
			const level = groundHeight(Math.floor(house.x), Math.floor(house.z));
			for (let x = house.x - 3; x <= house.x + 3; x += 0.1) {
				for (let z = house.z - 3; z <= house.z + 3; z += 0.1) {
					const spot = { x: x - MAP_WIDTH / 2, z: z - MAP_DEPTH / 2 };
					if (!canStandAt(spot.x, spot.z, RADIUS, BLOCKED) || heightAt(spot.x, spot.z) !== level) continue;
					expect(isInside(house, x, z), `${x},${z}`).toBe(false);
				}
			}
		}
	});
});

describe("what the camera sees", () => {
	const roads = tilesOf("path", "stone", "planks", "stairs");

	it("shows at least half of whoever stands on a road, behind any house or terrace", () => {
		for (const { tx, tz } of roads) {
			for (const [dx, dz] of [
				[0.25, 0.25],
				[0.75, 0.25],
				[0.25, 0.75],
				[0.75, 0.75],
			] as const) {
				const share = hiddenShare(bodyAt(tx + dx, tz + dz));
				expect(share, `road at ${tx + dx},${tz + dz}`).toBeLessThanOrEqual(0.5);
			}
		}
	});

	it("shows at least half of whoever stands at a door, and of everyone who lives here", () => {
		for (const house of HOUSES) {
			const { x, z } = doorstepOf(house);
			expect(hiddenShare(bodyAt(x, z)), `door of the house at ${house.x},${house.z}`).toBeLessThanOrEqual(0.5);
		}
		for (const npc of NPCS) {
			expect(hiddenShare(bodyAt(npc.tx + 0.5, npc.tz + 0.5)), npc.id).toBeLessThanOrEqual(0.5);
		}
	});

	it("is not blocked by trees either, whatever the seed", () => {
		const bodies = [
			...roads.map(({ tx, tz }) => ({ name: `road at ${tx},${tz}`, body: bodyAt(tx + 0.5, tz + 0.5) })),
			...HOUSES.map((house) => ({
				name: `door of the house at ${house.x},${house.z}`,
				body: bodyAt(doorstepOf(house).x, doorstepOf(house).z),
			})),
			...NPCS.map((npc) => ({ name: npc.id, body: bodyAt(npc.tx + 0.5, npc.tz + 0.5) })),
		];
		forEachSeed(50, (seed) => {
			const plants = tallPlants(plantValley(seed));
			for (const { name, body } of bodies) {
				const at = body[0];
				const near = plants.filter((plant) => at !== undefined && Math.abs(plant.x - at.x) < 2);
				expect(hiddenShare(body, near), name).toBeLessThanOrEqual(0.5);
			}
		});
	});
});

describe("collision", () => {
	it("blocks water, wasteland, cliffs, houses, props and everything outside the map", () => {
		const [house] = HOUSES.map((candidate) => coveredTiles(candidate)[0]);
		const [lamp] = LAMPS;
		if (house === undefined || lamp === undefined) throw new Error("The village is empty");
		const spots = [{ tx: 43, tz: 30 }, { tx: 60, tz: 20 }, { tx: 20, tz: 2 }, CAMPFIRE, house, lamp];
		for (const { tx, tz } of spots) {
			const { x, z } = tileCenter(tx, tz);
			expect(isBlockedAt(x, z, BLOCKED), `tile ${tx},${tz}`).toBe(true);
		}
		expect(isBlockedAt(-MAP_WIDTH, 0, BLOCKED)).toBe(true);
		expect(isBlockedAt(0, MAP_DEPTH, BLOCKED)).toBe(true);
	});

	it("lets the hero cross the river only on the bridge", () => {
		const east = tileCenter(47, 24);
		const crossed = walk(east, -0.08, 0, 100);
		expect(crossed.x).toBeLessThan(tileCenter(41, 24).x);
		for (const tz of [22, 25]) {
			const { x, z } = tileCenter(43, tz);
			expect(canStandAt(x, z, RADIUS, BLOCKED)).toBe(false);
		}
	});

	it("slides along a wall instead of stopping", () => {
		// On the road just south of the empty house's yard, pushing north-east into the wasteland.
		const start = tileCenter(65, 23);
		const z = start.z - 0.5 + RADIUS + 0.01;
		const moved = moveWithCollision(start.x, z, 0.2, -0.2, RADIUS, BLOCKED);
		expect(moved.x).toBeCloseTo(start.x + 0.2);
		expect(moved.z).toBe(z);
	});
});

describe("collision with a townsperson", () => {
	const resident = { x: 0, z: 0 };
	const close = { x: 0, z: 0.4 };
	const far = { x: 0, z: 0.8 };

	it("blocks approaching within the resident's space, even from inside it", () => {
		expect(bumpsIntoResident(far, close, resident)).toBe(true);
		expect(bumpsIntoResident(close, { x: 0, z: 0.2 }, resident)).toBe(true);
	});

	it("allows approaching to the boundary, holding the same distance, or moving away", () => {
		expect(bumpsIntoResident(far, { x: 0, z: 0.6 }, resident)).toBe(false);
		expect(bumpsIntoResident(close, { x: 0.4, z: 0 }, resident)).toBe(false);
		expect(bumpsIntoResident(close, { x: 0, z: 0.5 }, resident)).toBe(false);
	});
});

describe("height", () => {
	it("returns zero height for coordinates outside the map", () => {
		for (const [tx, tz] of [
			[-1, 4],
			[MAP_WIDTH, 4],
			[20, -1],
			[20, MAP_DEPTH],
		] as const) {
			const { x, z } = tileCenter(tx, tz);
			expect(groundHeight(tx, tz)).toBe(0);
			expect(heightAt(x, z)).toBe(0);
		}
	});

	it("climbs evenly up a flight of stairs, in each of its three directions", () => {
		// From the plaza to the upper street, from the road in the west to the west hill, and up from the bridge.
		const north = tileCenter(30, 16);
		expect(heightAt(north.x, north.z + 0.499)).toBeCloseTo(2 * LEVEL_HEIGHT, 2);
		expect(heightAt(north.x, north.z)).toBeCloseTo(2.5 * LEVEL_HEIGHT, 2);
		expect(heightAt(north.x, north.z - 0.499)).toBeCloseTo(3 * LEVEL_HEIGHT, 2);
		const east = tileCenter(9, 23);
		expect(heightAt(east.x - 0.499, east.z)).toBeCloseTo(2 * LEVEL_HEIGHT, 2);
		expect(heightAt(east.x + 0.499, east.z)).toBeCloseTo(3 * LEVEL_HEIGHT, 2);
		const west = tileCenter(39, 23);
		expect(heightAt(west.x + 0.499, west.z)).toBeCloseTo(LEVEL_HEIGHT, 2);
		expect(heightAt(west.x - 0.499, west.z)).toBeCloseTo(2 * LEVEL_HEIGHT, 2);
	});

	it("takes the hero from the lower street up to the upper street by the stairs, and back", () => {
		const start = tileCenter(30, 32);
		const top = walk(start, 0, -0.08, 400);
		expect(heightAt(top.x, top.z)).toBeCloseTo(4 * LEVEL_HEIGHT);
		const bottom = walk(top, 0, 0.08, 400);
		expect(heightAt(bottom.x, bottom.z)).toBeLessThanOrEqual(LEVEL_HEIGHT);
	});

	it("takes the hero along the road from the farm into the village and over the west hill", () => {
		const start = tileCenter(60, 23);
		const end = walk(start, -0.08, 0, 1200);
		expect(end.x).toBeLessThan(tileCenter(1, 23).x);
	});

	it("stops the hero at the foot of a terrace wall", () => {
		// On the plaza, east of the stairs, walking north into the wall of the upper street.
		const end = walk(tileCenter(33, 17), 0, -0.08, 100);
		expect(heightAt(end.x, end.z)).toBeCloseTo(2 * LEVEL_HEIGHT);
	});

	it("stops the hero at the edge of a drop", () => {
		// On the upper street, east of the stairs, walking south towards the edge above the plaza.
		const end = walk(tileCenter(33, 14), 0, 0.08, 100);
		expect(heightAt(end.x, end.z)).toBeCloseTo(4 * LEVEL_HEIGHT);
	});

	it("lets nobody onto stairs from the side", () => {
		const beside = tileCenter(29, 16);
		const end = walk({ x: beside.x, z: beside.z - 0.2 }, 0.08, 0, 100);
		expect(end.x).toBeLessThan(tileCenter(30, 16).x);
	});
});

describe("townspeople who stroll about", () => {
	it("rests for a second before retrying when all candidate destinations are blocked", () => {
		// On the road through the wasteland, looking for a way into the brambles.
		const home = tileCenter(65, 23);
		const thicket = tileCenter(65, 21);
		expect(canStandAt(home.x, home.z, RADIUS, BLOCKED)).toBe(true);
		expect(canStandAt(thicket.x, thicket.z, RADIUS, BLOCKED)).toBe(false);
		let draws = 0;
		const draw = () => {
			draws++;
			return draws === 1 || draws % 2 === 0 ? 0.5 : 0;
		};
		const walker = new Wanderer(home, 2, draw, BLOCKED);

		walker.update(2, null);
		expect(draws).toBe(13);
		walker.update(0.75, null);
		expect(draws).toBe(13);
		walker.update(0.25, null);
		expect(draws).toBe(25);
		expect(walker.moving).toBe(false);
		expect({ x: walker.x, z: walker.z }).toEqual(home);
	});

	it("stay near home, on ground they can stand on, and never change terrace without stairs", () => {
		for (const npc of NPCS.filter((candidate) => candidate.wander > 0)) {
			const home = tileCenter(npc.tx, npc.tz);
			const walker = new Wanderer(home, npc.wander, createRandom(npc.tx * 100 + npc.tz), BLOCKED);
			let walked = 0;
			for (let frame = 0; frame < 4000; frame++) {
				const before = { x: walker.x, z: walker.z };
				walker.update(1 / 30, null);
				walked += Math.hypot(walker.x - before.x, walker.z - before.z);
				expect(canStandAt(walker.x, walker.z, RADIUS, BLOCKED), npc.id).toBe(true);
				expect(Math.abs(heightAt(walker.x, walker.z) - heightAt(before.x, before.z))).toBeLessThanOrEqual(STEP_HEIGHT);
				expect(Math.abs(walker.x - home.x)).toBeLessThanOrEqual(npc.wander + 0.01);
				expect(Math.abs(walker.z - home.z)).toBeLessThanOrEqual(npc.wander + 0.01);
			}
			expect(walked, npc.id).toBeGreaterThan(1);
		}
	});

	it("stop and turn to the hero when the hero comes close", () => {
		const npc = NPCS.find((candidate) => candidate.wander > 0);
		if (npc === undefined) throw new Error("Nobody strolls");
		const home = tileCenter(npc.tx, npc.tz);
		const walker = new Wanderer(home, npc.wander, createRandom(1), BLOCKED);
		for (let frame = 0; frame < 300; frame++) walker.update(1 / 30, { x: walker.x + 1, z: walker.z });
		expect(walker.moving).toBe(false);
		expect(walker.facing).toBe("right");
		expect({ x: walker.x, z: walker.z }).toEqual(home);
	});
});
