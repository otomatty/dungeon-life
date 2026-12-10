import { describe, expect, it } from "vite-plus/test";
import { CONVERSATIONS } from "../src/client/game/content.ts";
import { createRandom } from "../src/client/game/random.ts";
import { Wanderer } from "../src/client/game/wander.ts";
import {
	bumpsIntoResident,
	CAMPFIRE,
	canStandAt,
	DUNGEON_ENTRANCE,
	groundHeight,
	heightAt,
	HOUSES,
	isBlockedAt,
	LAMPS,
	MAP_DEPTH,
	MAP_WIDTH,
	moveWithCollision,
	NPCS,
	PLAYER_START,
	PROPS,
	STEP_HEIGHT,
	tileCenter,
	TILES,
	WELL,
	type TilePos,
} from "../src/client/game/map.ts";

const RADIUS = 0.28;

/** Walks in a straight line in small steps, as the game does frame by frame. */
function walk(from: { x: number; z: number }, dx: number, dz: number, steps: number): { x: number; z: number } {
	let spot = from;
	for (let i = 0; i < steps; i++) spot = moveWithCollision(spot.x, spot.z, dx, dz, RADIUS);
	return spot;
}

/** Height at which a tile is left or entered through one of its sides (stairs only join north and south). */
const edge = (tx: number, tz: number, dx: number, dz: number): number | null => {
	const tile = TILES[tz]?.[tx];
	if (tile === undefined) return null;
	if (tile.ground !== "stairs") return tile.height;
	if (dx !== 0) return null;
	return dz < 0 ? tile.height + 1 : tile.height;
};
const open = (tx: number, tz: number) => {
	const { x, z } = tileCenter(tx, tz);
	return !isBlockedAt(x, z);
};

/** Every tile the hero can get to from the start, going from tile to tile on foot. */
function reachableTiles(): Set<string> {
	const start = { tx: Math.floor(PLAYER_START.x + MAP_WIDTH / 2), tz: Math.floor(PLAYER_START.z + MAP_DEPTH / 2) };
	const seen = new Set([`${start.tx},${start.tz}`]);
	const queue = [start];
	for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
		for (const [dx, dz] of [
			[1, 0],
			[-1, 0],
			[0, 1],
			[0, -1],
		] as const) {
			const to = { tx: next.tx + dx, tz: next.tz + dz };
			const key = `${to.tx},${to.tz}`;
			if (seen.has(key) || !open(to.tx, to.tz)) continue;
			const out = edge(next.tx, next.tz, dx, dz);
			const into = edge(to.tx, to.tz, -dx, -dz);
			if (out === null || into === null || Math.abs(out - into) > STEP_HEIGHT) continue;
			seen.add(key);
			queue.push(to);
		}
	}
	return seen;
}

describe("map data", () => {
	it("is a full rectangle", () => {
		expect(TILES).toHaveLength(MAP_DEPTH);
		for (const row of TILES) expect(row).toHaveLength(MAP_WIDTH);
	});

	it("places every prop on open ground inside the map", () => {
		const placed = [...LAMPS, ...PROPS, ...NPCS, CAMPFIRE, DUNGEON_ENTRANCE, WELL, { tx: WELL.tx + 1, tz: WELL.tz }];
		for (const { tx, tz } of placed) {
			const tile = TILES[tz]?.[tx];
			expect(tile, `tile ${tx},${tz}`).toBeDefined();
			expect(["grass", "path", "stone"], `tile ${tx},${tz}`).toContain(tile?.ground);
			expect(tile?.deco, `tile ${tx},${tz}`).toBeNull();
		}
	});

	it("keeps every house on level, open grass", () => {
		for (const house of HOUSES) {
			const level = groundHeight(house.tx, house.tz);
			for (let dz = 0; dz < house.depth; dz++) {
				for (let dx = 0; dx < house.width; dx++) {
					const tile = TILES[house.tz + dz]?.[house.tx + dx];
					expect(tile, `tile ${house.tx + dx},${house.tz + dz}`).toEqual({
						ground: "grass",
						deco: null,
						height: level,
					});
				}
			}
		}
	});

	it("keeps the ground behind every house out of reach", () => {
		// The low camera cannot see behind a building, so the player must not be able to go there.
		for (const house of HOUSES) {
			for (let dx = 0; dx < house.width; dx++) {
				const behind = tileCenter(house.tx + dx, house.tz - 1);
				expect(isBlockedAt(behind.x, behind.z)).toBe(true);
			}
		}
	});

	it("has ground that climbs away from the camera in terraces", () => {
		// Up the road from the meadow: meadow, lower, middle and upper terrace.
		expect([27, 19, 13, 7].map((tz) => groundHeight(20, tz))).toEqual([0, 1, 2, 3]);
		// The cliffs behind the village stand higher than any roof.
		expect(groundHeight(20, 0)).toBeGreaterThan(groundHeight(20, 3));
		expect(groundHeight(20, 3)).toBeGreaterThan(5);
	});

	it("lets the hero walk to everyone and everything", () => {
		const reachable = reachableTiles();
		const besideReachable = ({ tx, tz }: TilePos) =>
			[
				[1, 0],
				[-1, 0],
				[0, 1],
				[0, -1],
			].some(([dx, dz]) => reachable.has(`${tx + (dx ?? 0)},${tz + (dz ?? 0)}`));
		for (const npc of NPCS) expect(besideReachable(npc), npc.id).toBe(true);
		expect(besideReachable(CAMPFIRE)).toBe(true);
		expect(besideReachable(DUNGEON_ENTRANCE)).toBe(true);
		// Every front door can be walked up to.
		for (const house of HOUSES) {
			expect(reachable.has(`${house.tx + house.door},${house.tz + house.depth}`), `door of house at ${house.tx}`).toBe(
				true,
			);
		}
	});

	it("gives every character something to say", () => {
		for (const npc of NPCS) expect(CONVERSATIONS[npc.id], npc.id).toBeDefined();
	});

	it("starts the player somewhere walkable", () => {
		expect(canStandAt(PLAYER_START.x, PLAYER_START.z, RADIUS)).toBe(true);
	});
});

describe("collision", () => {
	it("blocks water, trees, props and everything outside the map", () => {
		const water = tileCenter(0, 22);
		const tree = tileCenter(0, 24);
		const cliff = tileCenter(10, 3);
		const lamp = tileCenter(LAMPS[0]?.tx ?? 0, LAMPS[0]?.tz ?? 0);
		const house = tileCenter(HOUSES[0]?.tx ?? 0, HOUSES[0]?.tz ?? 0);
		for (const spot of [water, tree, cliff, lamp, house]) expect(isBlockedAt(spot.x, spot.z)).toBe(true);
		expect(isBlockedAt(-MAP_WIDTH, 0)).toBe(true);
		expect(isBlockedAt(0, MAP_DEPTH)).toBe(true);
	});

	it("lets the player cross the river only on the bridge", () => {
		const bridge = tileCenter(19, 22);
		expect(canStandAt(bridge.x, bridge.z, RADIUS)).toBe(true);
		const besideBridge = tileCenter(18, 22);
		expect(canStandAt(besideBridge.x, besideBridge.z, RADIUS)).toBe(false);
	});

	it("slides along a wall instead of stopping", () => {
		// Standing just south of the river, pushing north-east: north is blocked, east is free.
		const start = tileCenter(8, 24);
		const z = start.z - 0.5 + RADIUS + 0.01;
		const moved = moveWithCollision(start.x, z, 0.2, -0.2, RADIUS);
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

	it("climbs evenly up a flight of stairs", () => {
		const { x } = tileCenter(19, 21);
		const south = tileCenter(19, 21).z + 0.5;
		expect(heightAt(x, south - 0.001)).toBeCloseTo(0, 2);
		expect(heightAt(x, south - 0.5)).toBeCloseTo(0.5, 2);
		expect(heightAt(x, south - 0.999)).toBeCloseTo(1, 2);
	});

	it("takes the hero from the meadow up to the street by the stairs", () => {
		const end = walk(PLAYER_START, 0, -0.08, 400);
		expect(heightAt(end.x, end.z)).toBe(3);
		// The street runs along row 6 and 7; the houses stop the hero there.
		expect(end.z).toBeLessThan(tileCenter(20, 7).z + 0.5);
	});

	it("takes the hero back down the stairs to the meadow", () => {
		const street = walk(PLAYER_START, 0, -0.08, 400);
		const end = walk(street, 0, 0.08, 400);
		expect(heightAt(street.x, street.z)).toBe(3);
		expect(heightAt(end.x, end.z)).toBe(0);
		expect(end.z).toBeGreaterThan(PLAYER_START.z);
	});

	it("stops the hero at the foot of a terrace wall", () => {
		// On the lower terrace, east of the stairs, walking north into the wall of the middle terrace.
		const start = tileCenter(25, 19);
		const end = walk(start, 0, -0.08, 100);
		expect(heightAt(end.x, end.z)).toBe(1);
		expect(end.z).toBeGreaterThan(tileCenter(25, 16).z + 0.5);
	});

	it("stops the hero at the edge of a drop", () => {
		// On the middle terrace, walking south towards the edge above the lower terrace.
		const start = tileCenter(25, 15);
		const end = walk(start, 0, 0.08, 100);
		expect(heightAt(end.x, end.z)).toBe(2);
		expect(end.z).toBeLessThan(tileCenter(25, 16).z + 0.5);
	});
});

describe("townspeople who stroll about", () => {
	it("rests for a second before retrying when all candidate destinations are blocked", () => {
		const home = tileCenter(8, 24);
		const river = tileCenter(8, 22);
		expect(canStandAt(home.x, home.z, RADIUS)).toBe(true);
		expect(canStandAt(river.x, river.z, RADIUS)).toBe(false);
		let draws = 0;
		const walker = new Wanderer(home, 2, () => {
			draws++;
			return draws === 1 || draws % 2 === 0 ? 0.5 : 0;
		});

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
			const walker = new Wanderer(home, npc.wander, createRandom(npc.tx * 100 + npc.tz));
			let walked = 0;
			for (let frame = 0; frame < 4000; frame++) {
				const before = { x: walker.x, z: walker.z };
				walker.update(1 / 30, null);
				walked += Math.hypot(walker.x - before.x, walker.z - before.z);
				expect(canStandAt(walker.x, walker.z, RADIUS), npc.id).toBe(true);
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
		const walker = new Wanderer(home, npc.wander, createRandom(1));
		for (let frame = 0; frame < 300; frame++) walker.update(1 / 30, { x: walker.x + 1, z: walker.z });
		expect(walker.moving).toBe(false);
		expect(walker.facing).toBe("right");
		expect({ x: walker.x, z: walker.z }).toEqual(home);
	});
});
