import { describe, expect, it } from "vite-plus/test";
import { isPlayerId, parseSaveData, SAVE_VERSION, type SaveData } from "../src/shared/save.ts";

const valid: SaveData = {
	version: SAVE_VERSION,
	player: { x: -0.5, z: 5.5, facing: "down" },
	timeOfDay: "night",
	playTimeSec: 120,
	gold: 340,
	bestFloor: 3,
	clears: 0,
	land: ["", "..oc", "o"],
	materials: { grass: 4, stone: 1, wood: 0 },
};
const NOTHING_CLEARED = { land: [], materials: { grass: 0, stone: 0, wood: 0 } };

describe("parseSaveData", () => {
	it("accepts a valid save", () => {
		expect(parseSaveData(valid)).toEqual(valid);
	});

	it("brings a version 1 save up to date", () => {
		const { player, timeOfDay, playTimeSec } = valid;
		expect(parseSaveData({ version: 1, player, timeOfDay, playTimeSec })).toEqual({
			...valid,
			...NOTHING_CLEARED,
			gold: 0,
			bestFloor: 0,
			clears: 0,
		});
	});

	it("brings a version 2 save up to date, with the wasteland untouched", () => {
		const { land: _land, materials: _materials, ...old } = valid;
		expect(parseSaveData({ ...old, version: 2 })).toEqual({ ...valid, ...NOTHING_CLEARED });
	});

	it("drops unknown keys", () => {
		const parsed = parseSaveData({ ...valid, cheat: true, player: { ...valid.player, gold: 9999 } });
		expect(parsed).toEqual(valid);
	});

	it.each([
		["a non-object", "save"],
		["null", null],
		["an unknown version", { ...valid, version: SAVE_VERSION + 1 }],
		["negative gold", { ...valid, gold: -5 }],
		["a floor that is not a whole number", { ...valid, bestFloor: 1.5 }],
		["a missing player", { ...valid, player: undefined }],
		["a non-finite coordinate", { ...valid, player: { ...valid.player, x: Number.NaN } }],
		["an out-of-range coordinate", { ...valid, player: { ...valid.player, z: 5000 } }],
		["an unknown facing", { ...valid, player: { ...valid.player, facing: "north" } }],
		["an unknown time of day", { ...valid, timeOfDay: "dusk" }],
		["a negative play time", { ...valid, playTimeSec: -1 }],
		["no land", { ...valid, land: undefined }],
		["land that is not a drawing", { ...valid, land: "..oc" }],
		["land with a row that is no text", { ...valid, land: ["o", 3] }],
		["land with an unknown sign", { ...valid, land: ["..x"] }],
		["land with too long a row", { ...valid, land: ["o".repeat(201)] }],
		["land with too many rows", { ...valid, land: Array.from({ length: 201 }, () => "o") }],
		["no materials", { ...valid, materials: undefined }],
		["a material that is not counted", { ...valid, materials: { grass: 1, stone: 1 } }],
		["less than none of a material", { ...valid, materials: { grass: -1, stone: 0, wood: 0 } }],
	])("rejects %s", (_name, input) => {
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
