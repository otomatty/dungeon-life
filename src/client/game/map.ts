// Map data and collision. This module has no rendering dependencies so it can
// be unit-tested on its own.

export type Ground = "grass" | "path" | "stone" | "water" | "bridge" | "cliff" | "stairs";
export type Deco = "tree" | "pine" | "bush" | "flower" | "rock";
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
	 * Height of the top surface, in world units. The village is built on terraces, so this differs
	 * from tile to tile. A stairs tile rises by one unit from this height at its south edge to the
	 * next terrace at its north edge.
	 */
	height: number;
}

export interface TilePos {
	tx: number;
	tz: number;
}

export interface HouseDef extends TilePos {
	/** Footprint in tiles. The front wall and the door face south (towards the camera). */
	width: number;
	depth: number;
	storeys: 1 | 2;
	roof: "slate" | "terracotta";
	/** Direction of the roof ridge: "x" turns a tiled slope to the camera, "z" turns a gable to it. */
	ridge: "x" | "z";
	/** Which tile of the front wall holds the door, counted from the west. */
	door: number;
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

export const MAP_WIDTH = 40;
export const MAP_DEPTH = 30;

/** How high a step the hero takes in their stride. Anything higher is a wall or a drop. */
export const STEP_HEIGHT = 0.4;

/**
 * The houses stand with their backs to something that cannot be walked on (the cliff, a hedge).
 * A building hides the ground directly behind it from the low camera, so nobody may go there.
 */
export const HOUSES: readonly HouseDef[] = [
	// The upper village, in a row under the cliff.
	{ tx: 3, tz: 4, width: 4, depth: 2, storeys: 2, roof: "terracotta", ridge: "x", door: 1 },
	{ tx: 9, tz: 4, width: 3, depth: 2, storeys: 1, roof: "slate", ridge: "z", door: 1 },
	{ tx: 13, tz: 4, width: 5, depth: 2, storeys: 2, roof: "slate", ridge: "x", door: 2 },
	{ tx: 22, tz: 4, width: 3, depth: 2, storeys: 2, roof: "terracotta", ridge: "z", door: 1 },
	{ tx: 27, tz: 4, width: 4, depth: 2, storeys: 1, roof: "terracotta", ridge: "x", door: 2 },
	{ tx: 33, tz: 4, width: 3, depth: 2, storeys: 2, roof: "slate", ridge: "z", door: 1 },
	// One on the bastion west of the plaza, one on the lower terrace by the river.
	{ tx: 3, tz: 13, width: 4, depth: 2, storeys: 1, roof: "slate", ridge: "x", door: 1 },
	{ tx: 30, tz: 18, width: 3, depth: 2, storeys: 2, roof: "terracotta", ridge: "z", door: 1 },
];

/** Street lamps, lit at night. */
export const LAMPS: readonly TilePos[] = [
	{ tx: 18, tz: 8 },
	{ tx: 13, tz: 12 },
	{ tx: 26, tz: 12 },
	{ tx: 18, tz: 19 },
	{ tx: 21, tz: 19 },
	{ tx: 22, tz: 25 },
];

export const PROPS: readonly PropDef[] = [
	{ kind: "barrel", tx: 7, tz: 6 },
	{ kind: "crate", tx: 8, tz: 6 },
	{ kind: "barrel", tx: 12, tz: 6 },
	{ kind: "crate", tx: 25, tz: 6 },
	{ kind: "crate", tx: 26, tz: 6 },
	{ kind: "barrel", tx: 31, tz: 6 },
	{ kind: "crate", tx: 24, tz: 11 },
	{ kind: "barrel", tx: 16, tz: 26 },
	{ kind: "crate", tx: 16, tz: 27 },
];

/** The well stands on the line between this tile and the next one to the east; both are blocked. */
export const WELL: TilePos = { tx: 16, tz: 12 };

export const CAMPFIRE: TilePos = { tx: 14, tz: 26 };

/** The way down into the dungeon, in the meadow east of the road. */
export const DUNGEON_ENTRANCE: TilePos = { tx: 26, tz: 26 };

export const NPCS: readonly NpcDef[] = [
	{ id: "townswoman", look: "townswoman", tx: 15, tz: 13, wander: 0 },
	{ id: "chief", look: "chief", tx: 23, tz: 8, wander: 0 },
	{ id: "merchant", look: "merchant", tx: 27, tz: 7, wander: 0 },
	{ id: "fisher", look: "fisher", tx: 17, tz: 24, wander: 1 },
	{ id: "child", look: "child", tx: 11, tz: 19, wander: 3 },
	{ id: "peddler", look: "peddler", tx: 12, tz: 26, wander: 1 },
	{ id: "youngMan", look: "youngMan", tx: 24, tz: 19, wander: 2 },
	{ id: "youngWoman", look: "youngWoman", tx: 9, tz: 8, wander: 2 },
	{ id: "oldWoman", look: "oldWoman", tx: 7, tz: 16, wander: 1 },
	{ id: "innkeeper", look: "innkeeper", tx: 33, tz: 20, wander: 1 },
	{ id: "shrineMaiden", look: "shrineMaiden", tx: 30, tz: 11, wander: 1 },
];

/** Tiles that hold up a pair of stairs (two tiles wide): the western tile of each flight. */
const STAIRS: readonly TilePos[] = [
	{ tx: 19, tz: 21 },
	{ tx: 19, tz: 16 },
	{ tx: 19, tz: 9 },
	{ tx: 33, tz: 12 },
];

/**
 * Builds the village. Row 0 is the far (north) edge; the camera looks north from low down, so the
 * ground climbs away from it in terraces and everything further back stands higher:
 *
 *   rows  0- 3  cliffs that close off the view (height 6 and 8)
 *   rows  4- 9  upper terrace (3): a row of houses under the cliff, and the village street
 *   rows 10-16  middle terrace (2): the plaza with the well; it juts out as a bastion in the west,
 *               and the upper terrace reaches down over it in the east
 *   rows 17-21  lower terrace (1), ending in a wall that drops into the river
 *   rows 22-23  the river, crossed by a bridge
 *   rows 24-29  the meadow (0): the camp, and the way down into the dungeon
 *
 * One road runs from the meadow over the bridge and up three flights of stairs to the street.
 */
function buildMap(): Tile[][] {
	const tiles = Array.from({ length: MAP_DEPTH }, () =>
		Array.from({ length: MAP_WIDTH }, (): Tile => ({ ground: "grass", deco: null, height: 0 })),
	);
	const at = (tx: number, tz: number): Tile => {
		const tile = tiles[tz]?.[tx];
		if (tile === undefined) throw new Error(`No tile at ${tx},${tz}`);
		return tile;
	};
	/** Changes every tile of a rectangle (both corners included). */
	const each = (
		x0: number,
		z0: number,
		x1: number,
		z1: number,
		change: (tile: Tile, tx: number, tz: number) => void,
	) => {
		for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) change(at(tx, tz), tx, tz);
	};
	const raise = (x0: number, z0: number, x1: number, z1: number, height: number) => {
		each(x0, z0, x1, z1, (tile) => {
			tile.height = height;
		});
	};
	const pave = (x0: number, z0: number, x1: number, z1: number, ground: Ground) => {
		each(x0, z0, x1, z1, (tile) => {
			tile.ground = ground;
		});
	};

	// The terraces, lowest first.
	raise(0, 0, 39, 21, 1);
	raise(0, 0, 39, 16, 2);
	raise(0, 17, 9, 18, 2);
	raise(0, 0, 39, 9, 3);
	raise(28, 10, 39, 12, 3);
	pave(0, 0, 39, 3, "cliff");
	raise(0, 2, 39, 3, 6);
	raise(0, 0, 39, 1, 8);
	pave(0, 22, 39, 23, "water");

	// The road from the meadow to the street, the plaza and the street itself.
	pave(19, 24, 20, 29, "path");
	pave(19, 22, 20, 23, "bridge");
	pave(19, 17, 20, 20, "path");
	pave(14, 11, 25, 14, "stone");
	pave(19, 15, 20, 15, "path");
	pave(19, 10, 20, 10, "path");
	pave(19, 8, 20, 8, "path");
	pave(3, 6, 36, 7, "path");
	pave(33, 8, 34, 11, "path");
	pave(33, 13, 34, 13, "path");
	for (const { tx, tz } of STAIRS) {
		// A flight starts at the height of the ground to its south.
		each(tx, tz, tx + 1, tz, (tile, x) => {
			tile.ground = "stairs";
			tile.height = at(x, tz + 1).height;
		});
	}

	// --- Plants ---
	const footprints = HOUSES.flatMap((house) =>
		Array.from({ length: house.width * house.depth }, (_unused, index) => ({
			tx: house.tx + (index % house.width),
			tz: house.tz + Math.floor(index / house.width),
		})),
	);
	const things: readonly TilePos[] = [
		...LAMPS,
		...PROPS,
		...NPCS,
		...STAIRS,
		CAMPFIRE,
		DUNGEON_ENTRANCE,
		WELL,
		{ tx: 20, tz: 27 },
	];
	/** True where nothing that blocks the way may grow: on and beside the road, around things, in front of doors. */
	const keepClear = (tx: number, tz: number) =>
		(tx >= 17 && tx <= 22) ||
		things.some((thing) => Math.abs(thing.tx - tx) <= 2 && Math.abs(thing.tz - tz) <= 1) ||
		HOUSES.some((house) => tx >= house.tx - 1 && tx <= house.tx + house.width && tz === house.tz + house.depth);
	/** True where something stands (the well takes two tiles). */
	const taken = (tx: number, tz: number) =>
		[...things, { tx: WELL.tx + 1, tz: WELL.tz }].some((thing) => thing.tx === tx && thing.tz === tz);
	const built = (tx: number, tz: number) => footprints.some((spot) => spot.tx === tx && spot.tz === tz);

	each(0, 4, 39, 29, (tile, tx, tz) => {
		if (tile.ground !== "grass" || built(tx, tz) || taken(tx, tz)) return;
		// A belt of trees closes off the west and east edges.
		if (tx <= 2 || tx >= 37) {
			if ((tx + tz) % 2 === 0) tile.deco = (tx * 3 + tz) % 5 === 0 ? "pine" : "tree";
			return;
		}
		// Elsewhere plants are scattered by a fixed pattern, so the map is the same every time.
		const roll = (tx * 73 + tz * 151 + tx * tz * 7) % 97;
		if (roll < 6) tile.deco = "flower";
		else if (!keepClear(tx, tz)) {
			if (roll < 9) tile.deco = "bush";
			else if (roll < 11) tile.deco = "rock";
			else if (roll < 13) tile.deco = roll === 11 ? "pine" : "tree";
		}
	});
	// A hedge behind every house that does not stand against the cliff.
	for (const house of HOUSES) {
		each(house.tx, house.tz - 1, house.tx + house.width - 1, house.tz - 1, (tile) => {
			if (tile.ground === "grass") tile.deco = "bush";
		});
	}
	return tiles;
}

export const TILES: readonly (readonly Tile[])[] = buildMap();

/**
 * Trees on the cliff terraces. Together with the cliffs they form a backdrop that fills the top
 * of the screen, so a low camera never looks out over the edge of the map.
 */
export const CLIFF_TREES: readonly (TilePos & { pine: boolean })[] = TILES.flatMap((row, tz) =>
	row.flatMap((tile, tx) =>
		tile.ground === "cliff" && (tx * 5 + tz * 3) % 4 === 0 ? [{ tx, tz, pine: (tx + tz) % 3 === 0 }] : [],
	),
);

/** Player start, in world coordinates (on the road south of the bridge, looking at the village). */
export const PLAYER_START = tileCenter(20, 27);

/** Height of the top surface of a tile, in world units (for stairs: of their lower, south edge). */
export function groundHeight(tx: number, tz: number): number {
	return TILES[tz]?.[tx]?.height ?? 0;
}

/** Height of the ground under a point of the world. Stairs climb evenly from their south edge to their north edge. */
export function heightAt(x: number, z: number): number {
	const tx = Math.floor(x + MAP_WIDTH / 2);
	const row = z + MAP_DEPTH / 2;
	const tz = Math.floor(row);
	const tile = TILES[tz]?.[tx];
	if (tile === undefined) return 0;
	return tile.ground === "stairs" ? tile.height + (tz + 1 - row) : tile.height;
}

/** World-space centre of a tile. The map is centred on the origin; +z is south. */
export function tileCenter(tx: number, tz: number): { x: number; z: number } {
	return { x: tx + 0.5 - MAP_WIDTH / 2, z: tz + 0.5 - MAP_DEPTH / 2 };
}

function buildBlockedGrid(): boolean[][] {
	const walkableGround = new Set<Ground>(["grass", "path", "stone", "bridge", "stairs"]);
	const blocked = TILES.map((row) =>
		row.map((tile) => !walkableGround.has(tile.ground) || (tile.deco !== null && tile.deco !== "flower")),
	);
	const block = (tx: number, tz: number) => {
		const row = blocked[tz];
		if (row !== undefined && tx >= 0 && tx < MAP_WIDTH) row[tx] = true;
	};
	for (const house of HOUSES) {
		for (let dz = 0; dz < house.depth; dz++) {
			for (let dx = 0; dx < house.width; dx++) block(house.tx + dx, house.tz + dz);
		}
	}
	// People who stroll about are kept apart from the hero as they move (see Game); only those who stand still block their tile.
	const standing = NPCS.filter((npc) => npc.wander === 0);
	for (const spot of [...LAMPS, ...PROPS, ...standing, CAMPFIRE, DUNGEON_ENTRANCE]) block(spot.tx, spot.tz);
	block(WELL.tx, WELL.tz);
	block(WELL.tx + 1, WELL.tz);
	return blocked;
}

const BLOCKED = buildBlockedGrid();

/** True when the tile containing the world point is blocked or outside the map. */
export function isBlockedAt(x: number, z: number): boolean {
	const tx = Math.floor(x + MAP_WIDTH / 2);
	const tz = Math.floor(z + MAP_DEPTH / 2);
	return BLOCKED[tz]?.[tx] ?? true;
}

/**
 * True when a body of the given radius centred on the world point touches no blocked tile and
 * stands on ground of one height: not half over the edge of a terrace, nor half inside its wall.
 */
export function canStandAt(x: number, z: number, radius: number): boolean {
	const height = heightAt(x, z);
	for (const [cornerX, cornerZ] of [
		[x - radius, z - radius],
		[x + radius, z - radius],
		[x - radius, z + radius],
		[x + radius, z + radius],
	] as const) {
		if (isBlockedAt(cornerX, cornerZ) || Math.abs(heightAt(cornerX, cornerZ) - height) > STEP_HEIGHT) return false;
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
): { x: number; z: number } {
	// A step may also not change the height by more than a stride: terraces are joined only by stairs.
	const free = (toX: number, toZ: number, fromX: number, fromZ: number) =>
		canStandAt(toX, toZ, radius) && Math.abs(heightAt(toX, toZ) - heightAt(fromX, fromZ)) <= STEP_HEIGHT;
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
