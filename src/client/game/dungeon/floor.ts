import { createRandom, pick, randomInt, type Random } from "../random.ts";
import { bossOf, MOBS, MONSTERS_BY_FLOOR, type MobKind } from "./content.ts";

// Floors of a dungeon are built fresh every time: the map is cut into a grid of sectors, each
// sector gets a room, and neighbouring rooms are joined by corridors. This module only decides
// where things are; it knows nothing about how they are drawn.

export const FLOOR_WIDTH = 34;
export const FLOOR_DEPTH = 24;
/** Every fifth floor is the lair of a boss. */
export const BOSS_EVERY = 5;

export interface Pos {
	tx: number;
	tz: number;
}

export interface Room {
	tx: number;
	tz: number;
	width: number;
	depth: number;
}

export interface FloorPlan {
	floor: number;
	width: number;
	depth: number;
	/** True where the hero can walk, one entry per tile, row by row. */
	open: readonly boolean[];
	rooms: readonly Room[];
	start: Pos;
	/** Where the stairs down are. On a boss floor the way on only appears once the boss is beaten. */
	stairs: Pos;
	/** Wall tiles that carry a burning torch. */
	torches: readonly Pos[];
	monsters: readonly (Pos & { kind: MobKind })[];
	chests: readonly (Pos & { mimic: boolean })[];
	boss: boolean;
}

const SECTOR_COLUMNS = 3;
const SECTOR_ROWS = 2;
const MIN_ROOM = 5;

export const isBossFloor = (floor: number) => floor % BOSS_EVERY === 0;

const center = (room: Room): Pos => ({
	tx: room.tx + Math.floor(room.width / 2),
	tz: room.tz + Math.floor(room.depth / 2),
});

/** Carves a corridor with one bend between two points. */
function carveCorridor(open: boolean[], from: Pos, to: Pos, random: Random) {
	const dig = (tx: number, tz: number) => {
		open[tz * FLOOR_WIDTH + tx] = true;
	};
	const horizontalFirst = random() < 0.5;
	const bend = horizontalFirst ? { tx: to.tx, tz: from.tz } : { tx: from.tx, tz: to.tz };
	for (const [a, b] of [
		[from, bend],
		[bend, to],
	] as const) {
		const stepX = Math.sign(b.tx - a.tx);
		const stepZ = Math.sign(b.tz - a.tz);
		let { tx, tz } = a;
		dig(tx, tz);
		while (tx !== b.tx || tz !== b.tz) {
			tx += stepX;
			tz += stepZ;
			dig(tx, tz);
		}
	}
}

/** Where along a room's north wall its torches hang, counted in tiles from the room's west side. */
function torchOffsets(room: Room, boss: boolean): readonly number[] {
	if (boss) return [3, 8, 12];
	return room.width >= 8 ? [1, room.width - 2] : [Math.floor(room.width / 2)];
}

function randomSpot(room: Room, random: Random): Pos {
	return {
		tx: randomInt(random, room.tx, room.tx + room.width - 1),
		tz: randomInt(random, room.tz, room.tz + room.depth - 1),
	};
}

/** Samples the room in the usual order until a spot can be used. */
export function findRoomSpot(room: Room, random: Random, canPlace: (spot: Pos) => boolean): Pos | undefined {
	for (let attempt = 0; attempt < 60; attempt++) {
		const spot = randomSpot(room, random);
		if (canPlace(spot)) return spot;
	}
	return undefined;
}

/** Counts the tiles reachable without crossing any of the chest tiles. */
function reachableTileCount(open: readonly boolean[], start: number, chests: ReadonlySet<number>): number {
	const queue = [start];
	const visited = new Set(queue);
	for (const tile of queue) {
		// The floor always has a wall around its edge, so horizontal steps cannot wrap across rows.
		for (const next of [tile - 1, tile + 1, tile - FLOOR_WIDTH, tile + FLOOR_WIDTH]) {
			if (open[next] !== true || chests.has(next) || visited.has(next)) continue;
			visited.add(next);
			queue.push(next);
		}
	}
	return visited.size;
}

/** Builds one floor. The same seed and floor number always give the same floor. */
export function generateFloor(seed: number, floor: number): FloorPlan {
	const random = createRandom(seed * 7919 + floor * 104729);
	const open = Array.from({ length: FLOOR_WIDTH * FLOOR_DEPTH }, () => false);
	const boss = isBossFloor(floor);
	const rooms: Room[] = [];

	if (boss) {
		// One great hall for the fight.
		rooms.push({ tx: 9, tz: 6, width: 16, depth: 12 });
	} else {
		const sectorWidth = Math.floor(FLOOR_WIDTH / SECTOR_COLUMNS);
		const sectorDepth = Math.floor(FLOOR_DEPTH / SECTOR_ROWS);
		for (let row = 0; row < SECTOR_ROWS; row++) {
			for (let column = 0; column < SECTOR_COLUMNS; column++) {
				// Rooms keep two tiles clear of the sector's edge, so walls always separate them.
				const width = randomInt(random, MIN_ROOM, sectorWidth - 4);
				const depth = randomInt(random, MIN_ROOM, sectorDepth - 4);
				rooms.push({
					tx: column * sectorWidth + randomInt(random, 2, sectorWidth - width - 2),
					tz: row * sectorDepth + randomInt(random, 2, sectorDepth - depth - 2),
					width,
					depth,
				});
			}
		}
	}

	for (const room of rooms) {
		for (let tz = room.tz; tz < room.tz + room.depth; tz++) {
			for (let tx = room.tx; tx < room.tx + room.width; tx++) open[tz * FLOOR_WIDTH + tx] = true;
		}
	}
	// Join every room to its neighbour on the right and the one below. That reaches every room,
	// and leaves loops, so there is more than one way round.
	rooms.forEach((room, index) => {
		const column = index % SECTOR_COLUMNS;
		const right = column < SECTOR_COLUMNS - 1 ? rooms[index + 1] : undefined;
		const below = rooms[index + SECTOR_COLUMNS];
		if (right !== undefined) carveCorridor(open, center(room), center(right), random);
		if (below !== undefined && (column !== 1 || random() < 0.5))
			carveCorridor(open, center(room), center(below), random);
	});

	const taken = new Set<number>();
	const key = (pos: Pos) => pos.tz * FLOOR_WIDTH + pos.tx;
	/** A free floor tile inside a room that nothing else stands on yet. */
	const place = (room: Room): Pos => {
		const spot = findRoomSpot(room, random, (candidate) => !taken.has(key(candidate)));
		if (spot === undefined) throw new Error("No free tile left in a room");
		taken.add(key(spot));
		return spot;
	};

	const firstRoom = rooms[0];
	const lastRoom = rooms.at(-1);
	if (firstRoom === undefined || lastRoom === undefined) throw new Error("A floor needs at least one room");
	// The hero starts in one corner room and the stairs are in the opposite one.
	const flipped = !boss && random() < 0.5;
	const startRoom = flipped ? lastRoom : firstRoom;
	const stairsRoom = flipped ? firstRoom : lastRoom;
	// The hero comes in through a doorway in the back wall of the start room, clear of its torches.
	const doorways = Array.from({ length: startRoom.width }, (_unused, offset) => offset).filter(
		(offset) => !torchOffsets(startRoom, boss).includes(offset),
	);
	const start = boss
		? { tx: firstRoom.tx + 8, tz: firstRoom.tz + firstRoom.depth - 2 }
		: { tx: startRoom.tx + (pick(random, doorways) ?? 0), tz: startRoom.tz };
	taken.add(key(start));
	const stairs = boss ? { tx: firstRoom.tx + 8, tz: firstRoom.tz + 1 } : place(stairsRoom);
	taken.add(key(stairs));

	const monsters: (Pos & { kind: MobKind })[] = [];
	const chests: (Pos & { mimic: boolean })[] = [];
	if (boss) {
		const king = bossOf(floor);
		monsters.push({ ...center(firstRoom), kind: king });
		taken.add(key(center(firstRoom)));
		const guard = MOBS[king].minion;
		if (guard !== null) for (let i = 0; i < 3; i++) monsters.push({ ...place(firstRoom), kind: guard });
	} else {
		const kinds = MONSTERS_BY_FLOOR.filter((entry) => floor >= entry.from && floor <= (entry.until ?? Infinity)).map(
			(entry) => entry.kind,
		);
		const others = rooms.filter((room) => room !== startRoom);
		const count = 4 + floor + randomInt(random, 0, 2);
		for (let i = 0; i < count; i++) {
			const room = pick(random, others);
			const kind = pick(random, kinds);
			if (room !== undefined && kind !== undefined) monsters.push({ ...place(room), kind });
		}
		const chestTiles = new Set<number>();
		const openCount = open.filter(Boolean).length;
		for (let i = randomInt(random, 1, 2); i > 0; i--) {
			const room = pick(random, others);
			if (room === undefined) continue;
			const spot = findRoomSpot(room, random, (candidate) => {
				const tile = key(candidate);
				if (taken.has(tile)) return false;
				chestTiles.add(tile);
				const connected = reachableTileCount(open, key(start), chestTiles) === openCount - chestTiles.size;
				if (!connected) chestTiles.delete(tile);
				return connected;
			});
			if (spot === undefined) continue;
			taken.add(key(spot));
			chests.push({ ...spot, mimic: floor >= 2 && random() < 0.18 });
		}
	}

	// A torch or two on the far (north) wall of every room, where the camera can see them.
	const torches: Pos[] = [];
	for (const room of rooms) {
		for (const offset of torchOffsets(room, boss)) {
			const torch = { tx: room.tx + offset, tz: room.tz - 1 };
			// A corridor may have been cut through the wall here; a torch needs solid wall behind it.
			if (open[key(torch)] !== true) torches.push(torch);
		}
	}

	return {
		floor,
		width: FLOOR_WIDTH,
		depth: FLOOR_DEPTH,
		open,
		rooms,
		start,
		stairs,
		torches,
		monsters,
		chests,
		boss,
	};
}

export function isOpen(plan: FloorPlan, tx: number, tz: number): boolean {
	if (tx < 0 || tz < 0 || tx >= plan.width || tz >= plan.depth) return false;
	return plan.open[tz * plan.width + tx] === true;
}
