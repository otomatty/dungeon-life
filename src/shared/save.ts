// Save-data contract shared by the game client and the Worker API.
// Both sides validate with parseSaveData, so a malformed payload is rejected
// by the API and a corrupted save is ignored by the client.

export const SAVE_VERSION = 3;

export const FACINGS = ["down", "up", "left", "right"] as const;
export type Facing = (typeof FACINGS)[number];

export const TIMES_OF_DAY = ["day", "night"] as const;
export type TimeOfDay = (typeof TIMES_OF_DAY)[number];

/** What the hero gathers while clearing the wasteland. */
export const MATERIALS = ["grass", "stone", "wood"] as const;
export type Material = (typeof MATERIALS)[number];
export type Materials = Readonly<Record<Material, number>>;

/** The signs the cleared land is drawn with in a save, one for each tile. */
export const LAND_SIGNS = {
	untouched: ".",
	/** The weeds are cut, but a rock, a stump or a dead tree still stands. */
	cut: "c",
	/** Nothing is left in the way. */
	open: "o",
} as const;

export interface SaveData {
	version: typeof SAVE_VERSION;
	player: { x: number; z: number; facing: Facing };
	timeOfDay: TimeOfDay;
	playTimeSec: number;
	/** Gold brought back to town. */
	gold: number;
	/** Deepest dungeon floor reached so far. */
	bestFloor: number;
	/** How many times the dungeon's boss has been beaten. */
	clears: number;
	/** The land the hero has cleared, drawn like the map: a row for every row of tiles (see LAND_SIGNS). */
	land: readonly string[];
	materials: Materials;
}

/** Response body of GET /api/saves/:playerId. A player who has never saved gets `save: null`. */
export type SaveResponse = { save: SaveData; updatedAt: string } | { save: null; updatedAt: null };

const MAX_COORDINATE = 1000;
const MAX_PLAY_TIME_SEC = 60 * 60 * 24 * 365 * 10;
const MAX_COUNT = 1_000_000_000;
/** No map is larger than this, in tiles, either way. */
const MAX_LAND_ROWS = 200;
const LAND_ROW_PATTERN = /^[.co]{0,200}$/u;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNumberInRange(value: unknown, min: number, max: number): value is number {
	return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function isCount(value: unknown): value is number {
	return isNumberInRange(value, 0, MAX_COUNT) && Number.isInteger(value);
}

function isOneOf<T extends string>(value: unknown, options: readonly T[]): value is T {
	return typeof value === "string" && options.some((option) => option === value);
}

function parseLand(value: unknown): string[] | null {
	if (!Array.isArray(value) || value.length > MAX_LAND_ROWS) return null;
	const rows = value.filter((row): row is string => typeof row === "string" && LAND_ROW_PATTERN.test(row));
	return rows.length === value.length ? rows : null;
}

function parseMaterials(value: unknown): Materials | null {
	if (!isRecord(value)) return null;
	const { grass, stone, wood } = value;
	return isCount(grass) && isCount(stone) && isCount(wood) ? { grass, stone, wood } : null;
}

/** What a save lacks that was made before the game kept it. */
const BEFORE_DUNGEON = { gold: 0, bestFloor: 0, clears: 0 };
const BEFORE_CLEARING = { land: [], materials: { grass: 0, stone: 0, wood: 0 } };

/** Adds what later versions keep to a save of an earlier one. Null when the version is unknown. */
function broughtUpToDate(input: Record<string, unknown>): Record<string, unknown> | null {
	switch (input["version"]) {
		case 1:
			return { ...input, ...BEFORE_DUNGEON, ...BEFORE_CLEARING };
		case 2:
			return { ...input, ...BEFORE_CLEARING };
		case SAVE_VERSION:
			return input;
		default:
			return null;
	}
}

/**
 * Returns a clean SaveData (unknown keys dropped), or null when the input is invalid.
 * Saves from version 1, which had no dungeon yet, and version 2, in which no land could be
 * cleared yet, are brought up to date.
 */
export function parseSaveData(input: unknown): SaveData | null {
	if (!isRecord(input)) return null;
	const current = broughtUpToDate(input);
	if (current === null) return null;
	const { player, timeOfDay, playTimeSec, gold, bestFloor, clears } = current;
	if (!isRecord(player)) return null;
	const { x, z, facing } = player;
	if (!isNumberInRange(x, -MAX_COORDINATE, MAX_COORDINATE)) return null;
	if (!isNumberInRange(z, -MAX_COORDINATE, MAX_COORDINATE)) return null;
	if (!isOneOf(facing, FACINGS)) return null;
	if (!isOneOf(timeOfDay, TIMES_OF_DAY)) return null;
	if (!isNumberInRange(playTimeSec, 0, MAX_PLAY_TIME_SEC)) return null;
	if (!isCount(gold) || !isCount(bestFloor) || !isCount(clears)) return null;
	const land = parseLand(current["land"]);
	const materials = parseMaterials(current["materials"]);
	if (land === null || materials === null) return null;
	return {
		version: SAVE_VERSION,
		player: { x, z, facing },
		timeOfDay,
		playTimeSec,
		gold,
		bestFloor,
		clears,
		land,
		materials,
	};
}

/** Player IDs are lowercase UUIDs generated by the client with crypto.randomUUID(). */
export function isPlayerId(value: string): boolean {
	return UUID_PATTERN.test(value);
}
