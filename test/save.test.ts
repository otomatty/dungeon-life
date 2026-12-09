import { describe, expect, it } from "vite-plus/test";
import { isPlayerId, parseSaveData, type SaveData } from "../src/shared/save.ts";

const valid: SaveData = {
	version: 2,
	player: { x: -0.5, z: 5.5, facing: "down" },
	timeOfDay: "night",
	playTimeSec: 120,
	gold: 340,
	bestFloor: 3,
	clears: 0,
};

describe("parseSaveData", () => {
	it("accepts a valid save", () => {
		expect(parseSaveData(valid)).toEqual(valid);
	});

	it("brings a version 1 save up to date", () => {
		const { gold: _gold, bestFloor: _bestFloor, clears: _clears, ...old } = valid;
		expect(parseSaveData({ ...old, version: 1 })).toEqual({ ...valid, gold: 0, bestFloor: 0, clears: 0 });
	});

	it("drops unknown keys", () => {
		const parsed = parseSaveData({ ...valid, cheat: true, player: { ...valid.player, gold: 9999 } });
		expect(parsed).toEqual(valid);
	});

	it.each([
		["a non-object", "save"],
		["null", null],
		["an unknown version", { ...valid, version: 3 }],
		["negative gold", { ...valid, gold: -5 }],
		["a floor that is not a whole number", { ...valid, bestFloor: 1.5 }],
		["a missing player", { ...valid, player: undefined }],
		["a non-finite coordinate", { ...valid, player: { ...valid.player, x: Number.NaN } }],
		["an out-of-range coordinate", { ...valid, player: { ...valid.player, z: 5000 } }],
		["an unknown facing", { ...valid, player: { ...valid.player, facing: "north" } }],
		["an unknown time of day", { ...valid, timeOfDay: "dusk" }],
		["a negative play time", { ...valid, playTimeSec: -1 }],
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
