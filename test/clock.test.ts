import { describe, expect, it } from "vite-plus/test";
import { MINUTE_OF, timeOfDayAt } from "../src/client/game/clock.ts";

describe("the clock of the village", () => {
	it("knows day from night, from midnight to midnight", () => {
		expect([0, 359, 360, 1079, 1080, 1439].map((minute) => timeOfDayAt(minute))).toEqual([
			"night",
			"night",
			"day",
			"day",
			"night",
			"night",
		]);
	});

	it("shows a time that fits what the player has chosen", () => {
		expect(timeOfDayAt(MINUTE_OF.day)).toBe("day");
		expect(timeOfDayAt(MINUTE_OF.night)).toBe("night");
	});
});
