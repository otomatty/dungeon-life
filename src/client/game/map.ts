// Map data and collision. This module has no rendering dependencies so it can
// be unit-tested on its own.

import { coveredTiles, doorstepOf, type HouseDef } from "./house.ts";
import { createRandom } from "./random.ts";
import { GROUND_DRAWING, LEVEL_DRAWING } from "./valley.ts";

/**
 * "wild" is the wasteland nobody has cleared yet, "planks" a bridge or a jetty over water. "cleared"
 * is wasteland the hero has worked on (see farm.ts); the drawing of the valley has none.
 */
export type Ground = "grass" | "wild" | "cleared" | "path" | "stone" | "water" | "planks" | "cliff" | "stairs";
export type Deco =
	| "tree"
	| "pine"
	| "bush"
	| "flower"
	| "rock"
	// These grow only in the wasteland.
	| "bramble"
	| "weeds"
	| "stump"
	| "deadTree";
/** The direction in which a flight of stairs climbs. None climbs south: the camera would see only its back. */
export type Climb = "north" | "east" | "west";
/** Which character sheet an NPC uses. */
export type NpcLook =
	| "townswoman"
	| "chief"
	| "merchant"
	| "fisher"
	| "innkeeper"
	| "shrineMaiden"
	| "peddler"
	| "youngMan"
	| "youngWoman"
	| "child"
	| "oldWoman";
/** These have only pictures seen from the front, so they stay where they are. The others can walk. */
export const STANDING_LOOKS: readonly NpcLook[] = ["townswoman", "chief", "merchant"];

export interface Tile {
	ground: Ground;
	deco: Deco | null;
	/**
	 * Height of the top surface, in world units. For water it is the height of the banks (the water
	 * itself lies WATER_DEPTH lower), for stairs that of their lower end: they climb one level.
	 */
	height: number;
	climbs: Climb | null;
}

/** Every tile of the valley, row by row from the north. */
export type Valley = readonly (readonly Tile[])[];

export interface TilePos {
	tx: number;
	tz: number;
}

export interface NpcDef extends TilePos {
	id: string;
	look: NpcLook;
	/** How far they stroll from their tile, in tiles. 0: they stand still. */
	wander: number;
}

export interface PropDef extends TilePos {
	kind: "barrel" | "crate";
}

/** A place where goods are kept. It stood here from the start, so a save tells only what is in it. */
export interface StoreDef extends TilePos {
	/** The name by which plans and saves know it. */
	id: string;
	kind: "yard" | "compost";
}

export const MAP_WIDTH = GROUND_DRAWING[0]?.length ?? 0;
export const MAP_DEPTH = GROUND_DRAWING.length;

/** Height of one level of the land, in world units. */
export const LEVEL_HEIGHT = 0.7;
/** How far the water lies below its banks. */
export const WATER_DEPTH = 0.28;
/** How high a step the hero takes in their stride. Anything higher is a wall or a drop. */
export const STEP_HEIGHT = 0.4;

/** The houses that have always stood here: six in the village, and the empty one across the river. */
export const HERO_HOUSE: HouseDef = {
	x: 50.1,
	z: 18.4,
	width: 4,
	depth: 2,
	turn: 14,
	storeys: 1,
	roof: "terracotta",
	ridge: "x",
	door: 1,
	vacant: true,
};
export const HOUSES: readonly HouseDef[] = [
	// The west hill.
	{ x: 20.5, z: 20.6, width: 3, depth: 2, turn: -16, storeys: 1, roof: "terracotta", ridge: "x", door: 1 },
	{ x: 13.9, z: 20.1, width: 3, depth: 2, turn: 33, storeys: 2, roof: "slate", ridge: "x", door: 1 },
	// The lower street.
	{ x: 27.1, z: 29.6, width: 3, depth: 2, turn: -13, storeys: 1, roof: "terracotta", ridge: "x", door: 1 },
	{ x: 23.3, z: 29.8, width: 3, depth: 2, turn: -5, storeys: 1, roof: "slate", ridge: "z", door: 1 },
	{ x: 36.1, z: 29.6, width: 3, depth: 2, turn: 14, storeys: 1, roof: "slate", ridge: "x", door: 1 },
	{ x: 40.2, z: 31, width: 3, depth: 2, turn: -24, storeys: 1, roof: "terracotta", ridge: "x", door: 1 },
	HERO_HOUSE,
];

/** Street lamps, lit at night. */
export const LAMPS: readonly TilePos[] = [
	{ tx: 18, tz: 22 },
	{ tx: 33, tz: 25 },
	{ tx: 41, tz: 22 },
	{ tx: 18, tz: 30 },
	{ tx: 32, tz: 30 },
	{ tx: 36, tz: 15 },
];

export const PROPS: readonly PropDef[] = [
	{ kind: "barrel", tx: 22, tz: 21 },
	{ kind: "crate", tx: 12, tz: 22 },
	{ kind: "barrel", tx: 29, tz: 30 },
	{ kind: "crate", tx: 20, tz: 30 },
	{ kind: "barrel", tx: 41, tz: 33 },
	{ kind: "crate", tx: 33, tz: 34 },
	{ kind: "barrel", tx: 36, tz: 34 },
	{ kind: "crate", tx: 47, tz: 20 },
];

/** A makeshift place to heap up cut grass, between the hero's house and the fields by the road. */
export const YARD: StoreDef = { id: "yard", kind: "yard", tx: 47, tz: 22 };
/** Where cut grass is heaped up to rot, by the bridge. Not next to the campfire: whoever rests there must not reach into it instead. */
export const COMPOST: StoreDef = { id: "compost", kind: "compost", tx: 45, tz: 22 };
export const STORES: readonly StoreDef[] = [YARD, COMPOST];

/** In the yard of the hero's house. */
export const CAMPFIRE: TilePos = { tx: 52, tz: 21 };

/** The way down into the dungeon, at the end of the ravine in the north-west. */
export const DUNGEON_ENTRANCE: TilePos = { tx: 4, tz: 9 };

/** Where the road leaves for the market town. Only carts go there; the hero turns back here. */
export const MARKET_ROAD_END: TilePos = { tx: MAP_WIDTH - 1, tz: 23 };

export const NPCS: readonly NpcDef[] = [
	{ id: "townswoman", look: "townswoman", tx: 28, tz: 22, wander: 0 },
	{ id: "chief", look: "chief", tx: 14, tz: 22, wander: 0 },
	{ id: "merchant", look: "merchant", tx: 35, tz: 22, wander: 0 },
	{ id: "fisher", look: "fisher", tx: 35, tz: 37, wander: 1 },
	{ id: "child", look: "child", tx: 20, tz: 29, wander: 2 },
	{ id: "peddler", look: "peddler", tx: 55, tz: 21, wander: 1 },
	{ id: "youngMan", look: "youngMan", tx: 33, tz: 29, wander: 2 },
	{ id: "youngWoman", look: "youngWoman", tx: 25, tz: 32, wander: 2 },
	{ id: "oldWoman", look: "oldWoman", tx: 17, tz: 19, wander: 1 },
	{ id: "innkeeper", look: "innkeeper", tx: 34, tz: 18, wander: 1 },
	{ id: "shrineMaiden", look: "shrineMaiden", tx: 4, tz: 12, wander: 1 },
];

interface Sign {
	ground: Ground;
	climbs?: Climb;
}

const SIGNS: ReadonlyMap<string, Sign> = new Map<string, Sign>([
	[".", { ground: "grass" }],
	[",", { ground: "wild" }],
	["=", { ground: "path" }],
	[":", { ground: "stone" }],
	["~", { ground: "water" }],
	["B", { ground: "planks" }],
	["A", { ground: "cliff" }],
	["^", { ground: "stairs", climbs: "north" }],
	[">", { ground: "stairs", climbs: "east" }],
	["<", { ground: "stairs", climbs: "west" }],
]);

/** Reads the two drawings of the valley (see valley.ts): the bare land, with nothing growing on it. */
export function readLand(groundRows: readonly string[], levelRows: readonly string[]): Tile[][] {
	return groundRows.map((row, tz) =>
		Array.from(row, (character, tx) => {
			const sign = SIGNS.get(character);
			const level = Number.parseInt(levelRows[tz]?.[tx] ?? "", 36);
			if (sign === undefined || Number.isNaN(level)) throw new Error(`谷の地図の (${tx}, ${tz}) を読めません。`);
			return { ground: sign.ground, deco: null, height: level * LEVEL_HEIGHT, climbs: sign.climbs ?? null };
		}),
	);
}

const WALKABLE: ReadonlySet<Ground> = new Set<Ground>(["grass", "cleared", "path", "stone", "planks", "stairs"]);
/** Where people walk every day: nothing grows on these, or so close that it hides who walks there. */
const TRODDEN: ReadonlySet<Ground> = new Set<Ground>(["path", "stone", "planks", "stairs"]);

/** Plants that stand taller than a person, with the height of their pictures in world units. */
const TALL: Partial<Record<Deco, number>> = { tree: 3.45, pine: 4, deadTree: 2.3 };
/** Half the height of a person: what stands in front may hide no more than this. */
const HALF_BODY = 0.6;
/** The camera looks down by 22 degrees: something hides the ground behind it for 2.5 times its height. */
const SIGHT_SLOPE = Math.tan((22 * Math.PI) / 180);

/** Everything someone stands in front of, or that stands on a tile of its own. */
const THINGS: readonly TilePos[] = [...LAMPS, ...PROPS, ...STORES, ...NPCS, CAMPFIRE, DUNGEON_ENTRANCE];
const HOUSE_TILES: readonly TilePos[] = HOUSES.flatMap((house) => coveredTiles(house));
const DOORSTEPS: readonly TilePos[] = HOUSES.map((house) => {
	const { x, z } = doorstepOf(house);
	return { tx: Math.floor(x), tz: Math.floor(z) };
});

/** Which tile of the wasteland is overgrown with what: the share of tiles, adding up to one. */
const OVERGROWTH: readonly (readonly [Deco, number])[] = [
	["weeds", 0.42],
	["bramble", 0.3],
	["rock", 0.12],
	["stump", 0.08],
	["bush", 0.05],
	["deadTree", 0.03],
];

function overgrowth(roll: number): Deco {
	let sum = 0;
	for (const [deco, share] of OVERGROWTH) {
		sum += share;
		if (roll < sum) return deco;
	}
	return "weeds";
}

/** The places as strings, to look them up by. */
function keysOf(spots: readonly TilePos[]): Set<string> {
	return new Set(spots.map(({ tx, tz }) => `${tx},${tz}`));
}

/**
 * The valley with its trees, bushes and rocks. The land is always the same; `seed` only decides
 * where things grow. Whatever the seed, nothing grows in anyone's way or hides those on the roads.
 */
export function plantValley(seed: number): Tile[][] {
	const tiles = readLand(GROUND_DRAWING, LEVEL_DRAWING);
	const random = createRandom(seed);
	const trodden = tiles.flatMap((row, tz) => row.flatMap((tile, tx) => (TRODDEN.has(tile.ground) ? [{ tx, tz }] : [])));
	const taken = keysOf([...THINGS, ...HOUSE_TILES, ...DOORSTEPS]);
	const inView = keysOf([...THINGS, ...DOORSTEPS, ...trodden]);
	const busy = [...THINGS, ...HOUSE_TILES, ...DOORSTEPS, ...trodden];

	/** True when something this tall on a tile would hide someone who stands behind it, further north. */
	const wouldHide = (tx: number, tz: number, top: number): boolean => {
		for (let back = 1; back * SIGHT_SLOPE < top; back++) {
			for (let side = -1; side <= 1; side++) {
				const height = tiles[tz - back]?.[tx + side]?.height;
				if (height === undefined || !inView.has(`${tx + side},${tz - back}`)) continue;
				if (top - back * SIGHT_SLOPE > height + HALF_BODY) return true;
			}
		}
		return false;
	};

	tiles.forEach((row, tz) => {
		row.forEach((tile, tx) => {
			// Both numbers are drawn for every tile, so a change to the map does not move plants elsewhere.
			const roll = random();
			const pick = random();
			if (taken.has(`${tx},${tz}`)) return;
			let deco: Deco | null = null;
			if (tile.ground === "wild") deco = overgrowth(roll);
			else if (tile.ground === "cliff") {
				if (roll < 0.22) deco = pick < 0.6 ? "pine" : "tree";
			} else if (tile.ground === "grass") {
				const away = Math.min(...busy.map((spot) => Math.max(Math.abs(spot.tx - tx), Math.abs(spot.tz - tz))));
				// Woods close in away from the roads and houses.
				const trees = Math.min(0.3, 0.035 * (away - 2));
				if (away > 2 && roll < trees) deco = pick < 0.35 ? "pine" : "tree";
				else if (away > 1 && roll > 0.93) deco = pick < 0.6 ? "bush" : "rock";
				else if (roll > 0.86) deco = "flower";
			}
			const tall = deco === null ? undefined : TALL[deco];
			if (tall !== undefined && wouldHide(tx, tz, tile.height + tall)) {
				deco = tile.ground === "wild" ? "weeds" : tile.ground === "cliff" ? null : "flower";
			}
			tile.deco = deco;
		});
	});
	return tiles;
}

/** The land every game is played on, with nothing growing on it. */
export const LAND: Valley = readLand(GROUND_DRAWING, LEVEL_DRAWING);

/** How far the land is drawn on past the edges of the map, in tiles. Nobody can walk there. */
export const SCENERY_MARGIN = 14;

/** The tile to draw at a place that may lie outside the map: there the land goes on as it was at the edge. */
export function sceneryAt(tx: number, tz: number): Tile | undefined {
	return LAND[Math.min(Math.max(tz, 0), MAP_DEPTH - 1)]?.[Math.min(Math.max(tx, 0), MAP_WIDTH - 1)];
}

/** Player start, in world coordinates (in front of the hero's house). */
export const PLAYER_START = tileCenter(50, 21);

/** Height of the top surface of a tile, in world units (for stairs: of their lower end). */
export function groundHeight(tx: number, tz: number): number {
	return LAND[tz]?.[tx]?.height ?? 0;
}

/** Height within a tile, at a point given as shares of its width (from the west) and depth (from the north). */
function heightWithin(tile: Tile, east: number, south: number): number {
	const climbed = { north: 1 - south, east, west: 1 - east };
	return tile.climbs === null ? tile.height : tile.height + climbed[tile.climbs] * LEVEL_HEIGHT;
}

/** Height of the ground under a point of the world. Stairs climb evenly from one end to the other. */
export function heightAt(x: number, z: number): number {
	const column = x + MAP_WIDTH / 2;
	const row = z + MAP_DEPTH / 2;
	const tile = LAND[Math.floor(row)]?.[Math.floor(column)];
	return tile === undefined ? 0 : heightWithin(tile, column - Math.floor(column), row - Math.floor(row));
}

/** World-space centre of a tile. The map is centred on the origin; +z is south. */
export function tileCenter(tx: number, tz: number): { x: number; z: number } {
	return { x: tx + 0.5 - MAP_WIDTH / 2, z: tz + 0.5 - MAP_DEPTH / 2 };
}

/** The tile under a point of the world. It may lie outside the map. */
export function tileAt(x: number, z: number): TilePos {
	return { tx: Math.floor(x + MAP_WIDTH / 2), tz: Math.floor(z + MAP_DEPTH / 2) };
}

/** For every tile, whether something keeps people from walking there. */
export function blockedTiles(tiles: Valley): boolean[][] {
	const blocked = tiles.map((row) =>
		row.map((tile) => !WALKABLE.has(tile.ground) || (tile.deco !== null && tile.deco !== "flower")),
	);
	// People who stroll about are kept apart from the hero as they move (see Game); only those who stand still block their tile.
	const standing = NPCS.filter((npc) => npc.wander === 0);
	for (const { tx, tz } of [...HOUSE_TILES, ...LAMPS, ...PROPS, ...STORES, ...standing, CAMPFIRE, DUNGEON_ENTRANCE]) {
		const row = blocked[tz];
		if (row !== undefined) row[tx] = true;
	}
	return blocked;
}

/** The four ways from a tile to the next, as steps along x and z. */
export const WAYS = [
	[1, 0],
	[-1, 0],
	[0, 1],
	[0, -1],
] as const;

/**
 * True when a tile lies within a stride of the one beside it, whatever stands there. This is judged
 * where the two meet, so stairs are entered and left only at their ends.
 */
export function isWithinStride(tiles: Valley, { tx, tz }: TilePos, dx: number, dz: number): boolean {
	const from = tiles[tz]?.[tx];
	const to = tiles[tz + dz]?.[tx + dx];
	if (from === undefined || to === undefined) return false;
	const leave = heightWithin(from, (1 + dx) / 2, (1 + dz) / 2);
	const enter = heightWithin(to, (1 - dx) / 2, (1 - dz) / 2);
	return Math.abs(leave - enter) <= STEP_HEIGHT;
}

/** For every tile, whether someone can walk there from the hero's house. */
export function reachableTiles(tiles: Valley, blocked: Blocked): boolean[][] {
	const reached = tiles.map((row) => row.map(() => false));
	const queue: TilePos[] = [tileAt(PLAYER_START.x, PLAYER_START.z)];
	for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
		const { tx, tz } = next;
		const row = reached[tz];
		if (row === undefined || row[tx] === true) continue;
		row[tx] = true;
		for (const [dx, dz] of WAYS) {
			if (blocked[tz + dz]?.[tx + dx] === false && isWithinStride(tiles, next, dx, dz))
				queue.push({ tx: tx + dx, tz: tz + dz });
		}
	}
	return reached;
}

/** For every tile, whether something keeps people from walking there. */
export type Blocked = readonly (readonly boolean[])[];

/** True when the tile containing the world point is blocked or outside the map. */
export function isBlockedAt(x: number, z: number, blocked: Blocked): boolean {
	const tx = Math.floor(x + MAP_WIDTH / 2);
	const tz = Math.floor(z + MAP_DEPTH / 2);
	return blocked[tz]?.[tx] ?? true;
}

/**
 * True when a body of the given radius centred on the world point touches no blocked tile and
 * stands on ground of one height: not half over the edge of a terrace, nor half inside its wall.
 */
export function canStandAt(x: number, z: number, radius: number, blocked: Blocked): boolean {
	const height = heightAt(x, z);
	for (const [cornerX, cornerZ] of [
		[x - radius, z - radius],
		[x + radius, z - radius],
		[x - radius, z + radius],
		[x + radius, z + radius],
	] as const) {
		if (isBlockedAt(cornerX, cornerZ, blocked) || Math.abs(heightAt(cornerX, cornerZ) - height) > STEP_HEIGHT)
			return false;
	}
	return true;
}

/**
 * Moves a body by (dx, dz), resolving each axis separately so that it slides
 * along walls instead of stopping dead.
 */
export function moveWithCollision(
	x: number,
	z: number,
	dx: number,
	dz: number,
	radius: number,
	blocked: Blocked,
): { x: number; z: number } {
	// A step may also not change the height by more than a stride: terraces are joined only by stairs.
	const free = (toX: number, toZ: number, fromX: number, fromZ: number) =>
		canStandAt(toX, toZ, radius, blocked) && Math.abs(heightAt(toX, toZ) - heightAt(fromX, fromZ)) <= STEP_HEIGHT;
	const nextX = free(x + dx, z, x, z) ? x + dx : x;
	const nextZ = free(nextX, z + dz, nextX, z) ? z + dz : z;
	return { x: nextX, z: nextZ };
}

/** The closest the hero can move towards a townsperson. */
const NPC_BODY_DISTANCE = 0.6;

/** An approaching step into a townsperson's space is blocked. The hero can always step away. */
export function bumpsIntoResident(
	from: { x: number; z: number },
	to: { x: number; z: number },
	resident: { x: number; z: number },
): boolean {
	const after = Math.hypot(resident.x - to.x, resident.z - to.z);
	return after < NPC_BODY_DISTANCE && after < Math.hypot(resident.x - from.x, resident.z - from.z);
}
