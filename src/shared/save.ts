// Save-data contract shared by the game client and the Worker API.
// Both sides validate with parseSaveData, so a malformed payload is rejected
// by the API and a corrupted save is ignored by the client.
// What each part is for, and which issue fills it, is told in docs/save.md.

import {
	count,
	flag,
	id,
	isRecord,
	list,
	nullable,
	number,
	object,
	oneOf,
	REFUSED,
	table,
	text,
	tileIndex,
	whole,
	type Check,
} from "./checks.ts";
import { plan, task, type Plan, type Task } from "./plan.ts";
import { broughtUpToDate, SAVE_VERSION } from "./saveVersions.ts";

export { SAVE_VERSION };

export const FACINGS = ["down", "up", "left", "right"] as const;
export type Facing = (typeof FACINGS)[number];

/** The signs the cleared land is drawn with in a save, one for each tile. */
export const LAND_SIGNS = {
	untouched: ".",
	/** The weeds are cut, but a rock, a stump or a dead tree still stands. */
	cut: "c",
	/** Nothing is left in the way. */
	open: "o",
} as const;

/** The land drawn like the map: a row for every row of tiles, a sign for every tile, "." where there is nothing to tell. */
export type Drawing = readonly string[];

/** How many there are of each kind of goods. */
export type Items = Readonly<Record<string, number>>;

export interface Spot {
	x: number;
	z: number;
	facing: Facing;
}

export interface Building {
	id: string;
	kind: string;
	/** Its north-west tile, and whether its ridge runs north to south. Null when it stood there from the start: the map knows where. */
	place: { tx: number; tz: number; turned: boolean } | null;
	/** 0 while it is being put up, 1 once it stands, and one more with every extension. */
	level: number;
	/** The work already put into its next level. */
	work: number;
	/** What is kept in it. */
	items: Items;
}

export interface Resident extends Spot {
	/** Who they are: their name, looks and talk are looked up by it. */
	id: string;
	/** The id of the building they live in. */
	home: string | null;
	/** How well they do each kind of work. Kinds left out they do like anyone else. */
	skills: Readonly<Record<string, number>>;
	/** What they carry. */
	items: Items;
	/** What they have been taught, and how far they have got. */
	task: Task | null;
}

/** Goods sold, or bought when `gold` is less than nothing. */
export interface Trade {
	day: number;
	item: string;
	count: number;
	gold: number;
}

/** A weapon, a suit of armour or the like. */
export interface Gear {
	kind: string;
	/** How often the smith has made it better. */
	plus: number;
	worn: boolean;
}

/** The way down that was interrupted: how the hero came to the floor they were on. It begins again from there. */
export interface Expedition {
	dungeon: string;
	seed: number;
	floor: number;
	turn: number;
	hp: number;
	food: number;
	light: number;
	gold: number;
	items: Items;
}

export interface SaveData {
	version: typeof SAVE_VERSION;
	/** Decides where trees and rocks stand. The valley is made from it again, so it is not in the save. */
	seed: number;
	/** `day`: how many days have gone by. The season follows from it. `minute`: of the day, from midnight. */
	time: { day: number; minute: number };
	playTimeSec: number;
	player: Spot;
	/** Gold brought back to town. */
	gold: number;
	/** What the hero has at hand. */
	items: Items;
	gear: readonly Gear[];
	/** What has become of the land. See LAND_SIGNS for the ground. */
	land: {
		ground: Drawing;
		/** A letter for the crop that grows on a tile. */
		crops: Drawing;
		/** For how many days it has grown, as a digit to base 36. */
		growth: Drawing;
		/** How rich the soil is, from 0 to 9. */
		soil: Drawing;
	};
	village: {
		/** The age the village has reached, from 1 to 6. */
		stage: number;
		/** Where the hero may build. */
		districts: readonly string[];
		/** What has been built, or changed since the start. */
		buildings: readonly Building[];
		residents: readonly Resident[];
		plans: readonly Plan[];
		/** The latest sales and purchases, the oldest first: prices follow from them. */
		trades: readonly Trade[];
		/** The entries that have been opened, in that order. */
		encyclopedia: readonly string[];
	};
	/** For every dungeon the hero has been in: the deepest floor reached, and how often its boss has been beaten. */
	dungeons: Readonly<Record<string, { bestFloor: number; clears: number }>>;
	expedition: Expedition | null;
}

/** Response body of GET /api/saves/:playerId. A player who has never saved gets `save: null`. */
export type SaveResponse = { save: SaveData; updatedAt: string } | { save: null; updatedAt: null };

const MAX_PLAY_TIME_SEC = 60 * 60 * 24 * 365 * 10;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

const coordinate = number(-1000, 1000);
const facing = oneOf(FACINGS);
const items = table(count);
const seed = whole(0, 0xffffffff);
const drawing = (row: RegExp) => list(text(row), 200);

const building = object<Building>({
	id,
	kind: id,
	place: nullable(object<{ tx: number; tz: number; turned: boolean }>({ tx: tileIndex, tz: tileIndex, turned: flag })),
	level: count,
	work: count,
	items,
});

const resident = object<Resident>({
	id,
	x: coordinate,
	z: coordinate,
	facing,
	home: nullable(id),
	skills: table(count),
	items,
	task: nullable(task),
});

const saveData: Check<SaveData> = object<SaveData>({
	version: (value) => (value === SAVE_VERSION ? SAVE_VERSION : REFUSED),
	seed,
	time: object<SaveData["time"]>({ day: count, minute: whole(0, 24 * 60 - 1) }),
	playTimeSec: number(0, MAX_PLAY_TIME_SEC),
	player: object<Spot>({ x: coordinate, z: coordinate, facing }),
	gold: count,
	items,
	gear: list(object<Gear>({ kind: id, plus: count, worn: flag }), 200),
	land: object<SaveData["land"]>({
		ground: drawing(/^[.co]{0,200}$/u),
		crops: drawing(/^[.a-z]{0,200}$/u),
		growth: drawing(/^[.0-9a-z]{0,200}$/u),
		soil: drawing(/^[.0-9]{0,200}$/u),
	}),
	village: object<SaveData["village"]>({
		stage: whole(1, 6),
		districts: list(id, 20),
		buildings: list(building, 100),
		residents: list(resident, 50),
		plans: list(plan, 50),
		trades: list(object<Trade>({ day: count, item: id, count, gold: whole(-1_000_000_000, 1_000_000_000) }), 200),
		encyclopedia: list(id, 500),
	}),
	dungeons: table(object<{ bestFloor: number; clears: number }>({ bestFloor: count, clears: count })),
	expedition: nullable(
		object<Expedition>({
			dungeon: id,
			seed,
			floor: count,
			turn: count,
			hp: count,
			food: count,
			light: count,
			gold: count,
			items,
		}),
	),
});

/**
 * Returns a clean SaveData (unknown keys dropped), or null when the input is invalid.
 * Saves of earlier versions are brought up to date first.
 */
export function parseSaveData(input: unknown): SaveData | null {
	const save = saveData(isRecord(input) ? broughtUpToDate(input) : null);
	return save === REFUSED ? null : save;
}

/** Player IDs are lowercase UUIDs generated by the client with crypto.randomUUID(). */
export function isPlayerId(value: string): boolean {
	return UUID_PATTERN.test(value);
}
