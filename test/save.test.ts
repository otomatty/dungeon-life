import { describe, expect, it } from "vite-plus/test";
import { newGame } from "../src/client/game/newGame.ts";
import { isPlayerId, parseSaveData, SAVE_VERSION } from "../src/shared/save.ts";
import v1 from "./saves/v1.json";
import v2 from "./saves/v2.json";
import v3 from "./saves/v3.json";
import v4 from "./saves/v4.json";

// A save of every version there has been, just as the game wrote it back then. They are never changed:
// for a new version, add one more.

/** What a village is like that nobody has built up yet. */
const YOUNG_VILLAGE = {
	stage: 1,
	districts: ["westHill", "lowerStreet"],
	buildings: [],
	residents: [],
	plans: [],
	trades: [],
	encyclopedia: [],
};
/** What no version before the fourth kept. The valley is the one that everybody had until then. */
const BEFORE_VERSION_4 = { version: SAVE_VERSION, seed: 20261230, gear: [], village: YOUNG_VILLAGE, expedition: null };
const UNTOUCHED = { ground: [], crops: [], growth: [], soil: [] };

/** The same thing, with the value that the names lead to replaced. */
function withValue(part: unknown, [name, ...rest]: readonly string[], value: unknown): unknown {
	if (name === undefined) return value;
	if (typeof part !== "object" || part === null || !(name in part))
		throw new Error(`見本のセーブに ${name} がありません。`);
	const entries = Object.entries(part).map(([key, entry]: [string, unknown]): [string, unknown] => [
		key,
		key === name ? withValue(entry, rest, value) : entry,
	]);
	return Array.isArray(part) ? entries.map(([, entry]) => entry) : Object.fromEntries(entries);
}

/**
 * A plan with so many lists inside one another. It is read from text, as a save is:
 * putting a very deep one together would itself take a deep stack.
 */
function nestedPlan(lists: number): unknown {
	const inner = lists - 1;
	return JSON.parse(
		`{"id":"p1","steps":[${'{"do":"repeat","times":null,"steps":['.repeat(inner)}${"]}".repeat(inner)}]}`,
	);
}

describe("a save of an earlier version", () => {
	it("from version 1, before the dungeon, goes on with nothing in the purse", () => {
		expect(parseSaveData(v1)).toEqual({
			...BEFORE_VERSION_4,
			time: { day: 0, minute: 1200 },
			playTimeSec: 120,
			player: { x: -0.5, z: 5.5, facing: "down" },
			gold: 0,
			items: { grass: 0, stone: 0, wood: 0 },
			land: UNTOUCHED,
			dungeons: { mossyRuins: { bestFloor: 0, clears: 0 } },
		});
	});

	it("from version 2 goes on with the wasteland untouched", () => {
		expect(parseSaveData(v2)).toEqual({
			...BEFORE_VERSION_4,
			time: { day: 0, minute: 480 },
			playTimeSec: 3600,
			player: { x: 1.5, z: -2.25, facing: "left" },
			gold: 340,
			items: { grass: 0, stone: 0, wood: 0 },
			land: UNTOUCHED,
			dungeons: { mossyRuins: { bestFloor: 3, clears: 0 } },
		});
	});

	it("from version 3 keeps the land that was cleared and what that yielded", () => {
		expect(parseSaveData(v3)).toEqual({
			...BEFORE_VERSION_4,
			time: { day: 0, minute: 1200 },
			playTimeSec: 7200,
			player: { x: 12.5, z: 4.5, facing: "up" },
			gold: 1200,
			items: { grass: 4, stone: 1, wood: 0 },
			land: { ...UNTOUCHED, ground: ["", "..oc", "o"] },
			dungeons: { mossyRuins: { bestFloor: 10, clears: 2 } },
		});
	});

	it.each([
		["no time of day", { ...v3, timeOfDay: "dusk" }],
		["land that is no drawing", { ...v3, land: "..oc" }],
		["no materials", { ...v3, materials: undefined }],
		["negative gold", { ...v2, gold: -5 }],
		["a missing player", { ...v1, player: undefined }],
	])("is refused with %s", (_name, input) => {
		expect(parseSaveData(input)).toBeNull();
	});
});

describe("a save of this version", () => {
	it("comes back as it was: the village, and everyone at the step of the plan where they left off", () => {
		expect(v4.version).toBe(SAVE_VERSION);
		expect(parseSaveData(v4)).toEqual(v4);
	});

	it("can be the start of a new game", () => {
		expect(parseSaveData(newGame(7))).toEqual(newGame(7));
		expect(newGame(8)).toEqual({ ...newGame(7), seed: 8 });
	});

	it("loses what nobody knows, at any depth", () => {
		const extra = {
			...v4,
			cheat: true,
			player: { ...v4.player, gold: 9999 },
			village: { ...v4.village, residents: v4.village.residents.map((resident) => ({ ...resident, mood: "sour" })) },
		};
		expect(parseSaveData(extra)).toEqual(v4);
	});

	it.each([
		["version", SAVE_VERSION + 1],
		["version", "4"],
		["seed", -1],
		["seed", 1.5],
		["time.day", -1],
		["time.minute", 1440],
		["playTimeSec", -1],
		["player", undefined],
		["player.x", Number.NaN],
		["player.z", 5000],
		["player.facing", "north"],
		["gold", -5],
		["gold", 1.5],
		["items", ["grass"]],
		["items", { grass: "many" }],
		["items", { "": 1 }],
		["items", { "../wheat": 1 }],
		["gear.0.worn", "yes"],
		["gear", Array.from({ length: 201 }, () => v4.gear[0])],
		["land", ["..oc"]],
		["land.ground", undefined],
		["land.ground", "..oc"],
		["land.ground", ["o", 3]],
		["land.ground", ["..x"]],
		["land.ground", ["o".repeat(201)]],
		["land.ground", Array.from({ length: 201 }, () => "o")],
		["land.crops", ["W"]],
		["land.growth", ["-1"]],
		["land.soil", ["a"]],
		["village.stage", 0],
		["village.stage", 7],
		["village.districts.0", 3],
		["village.buildings.1.place.tx", 200],
		["village.buildings.1.place.turned", 1],
		["village.buildings.1.id", "b 1"],
		["village.buildings.2.level", -1],
		["village.residents.0.home", 12],
		["village.residents.0.skills", { till: -1 }],
		["village.residents.0.task.marks.0.step", -1],
		["village.residents.0.task.marks.0.otherwise", null],
		["village.plans.0.steps.0.do", "command"],
		["village.plans.0.steps.0.at", { tx: 1 }],
		["village.plans.0.steps.1.times", -1],
		["village.plans.0.steps.1.steps.0.when.is", "maybe"],
		["village.plans.0.steps.1.steps.0.when.item", undefined],
		["village.plans.0.steps.1.steps.0.otherwise.1.count", "all"],
		["village.plans.0.steps", Array.from({ length: 101 }, () => v4.village.plans[0]?.steps[0])],
		["village.trades.0.gold", 0.5],
		["village.encyclopedia.1", ""],
		["dungeons.mossyRuins.bestFloor", 1.5],
		["dungeons.mossyRuins", null],
		["expedition.floor", undefined],
		["expedition.items", null],
	])("is refused when %s is %j", (path, value) => {
		expect(parseSaveData(withValue(v4, path.split("."), value))).toBeNull();
	});

	it("takes a plan with lists ten deep, and refuses any deeper one without running out of stack", () => {
		const read = (lists: number) => parseSaveData(withValue(v4, ["village", "plans", "0"], nestedPlan(lists)));
		expect(read(10)?.village.plans[0]).toEqual(nestedPlan(10));
		expect(read(11)).toBeNull();
		expect(read(20_000)).toBeNull();
	});

	it.each([["save"], [null], [undefined], [[]], [{}]])("is not %j", (input) => {
		expect(parseSaveData(input)).toBeNull();
	});
});

describe("isPlayerId", () => {
	it("accepts a UUID from crypto.randomUUID()", () => {
		expect(isPlayerId(crypto.randomUUID())).toBe(true);
	});

	it.each(["", "abc", "../../etc/passwd", "3F2504E0-4F89-41D3-9A0C-0305E82C3301"])("rejects %j", (value) => {
		expect(isPlayerId(value)).toBe(false);
	});
});
