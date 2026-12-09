import { isOpen, type FloorPlan, type Pos } from "./floor.ts";

// What the hero can see of a floor, decided by where they stand, as in the classic dungeon games:
// in a room they see the whole room and one tile into each way out; in a corridor only the tiles
// next to them, plus the mouth of a room they are about to step into.
//
// This module has no rendering dependencies, so it can be unit-tested.

/** How far into a room the hero sees from the corridor that leads to it. */
const MOUTH_REACH = 2;

const STEPS: readonly (readonly [number, number])[] = [
	[1, 0],
	[-1, 0],
	[0, 1],
	[0, -1],
];

function roomAt(plan: FloorPlan, tx: number, tz: number) {
	return plan.rooms.find(
		(room) => tx >= room.tx && tx < room.tx + room.width && tz >= room.tz && tz < room.tz + room.depth,
	);
}

/** The whole room the hero stands in, or just the corridor around them. */
function seeRooms(plan: FloorPlan, hero: Pos, lit: boolean, see: (tx: number, tz: number) => void) {
	const room = roomAt(plan, hero.tx, hero.tz);
	if (room !== undefined && lit) {
		// The room, and the ring around it: that takes in the first tile of every way out.
		for (let tz = room.tz - 1; tz <= room.tz + room.depth; tz++) {
			for (let tx = room.tx - 1; tx <= room.tx + room.width; tx++) see(tx, tz);
		}
		return;
	}
	// In a corridor (or in the dark): only where one step would take the hero.
	for (const [dx, dz] of STEPS) {
		const tx = hero.tx + dx;
		const tz = hero.tz + dz;
		if (!isOpen(plan, tx, tz)) continue;
		see(tx, tz);
		// If that step leads into a room, its mouth shows: a few tiles around the way in.
		const mouth = lit && room === undefined ? roomAt(plan, tx, tz) : undefined;
		if (mouth === undefined) continue;
		for (let mz = tz - MOUTH_REACH; mz <= tz + MOUTH_REACH; mz++) {
			for (let mx = tx - MOUTH_REACH; mx <= tx + MOUTH_REACH; mx++) {
				if (roomAt(plan, mx, mz) === mouth) see(mx, mz);
			}
		}
	}
}

/**
 * Which floor tiles the hero sees right now: one entry per tile of the plan, row by row.
 * `lit`: whether their torch still burns. Without it they see no further than the next tile.
 */
export function visibleTiles(plan: FloorPlan, hero: Pos, lit: boolean): boolean[] {
	const visible = Array.from({ length: plan.width * plan.depth }, () => false);
	const see = (tx: number, tz: number) => {
		if (isOpen(plan, tx, tz)) visible[tz * plan.width + tx] = true;
	};
	see(hero.tx, hero.tz);
	seeRooms(plan, hero, lit, see);
	return visible;
}
