import { describe, expect, it } from "vite-plus/test";
import { QUALITY, readQuality } from "../../prototypes/shibuya/src/shared/quality.ts";

describe("Shibuya quality", () => {
	it.each(["low", "mid", "high"])("reads q=%s from the URL", (quality) => {
		expect(readQuality(new URLSearchParams(`?q=${quality}&yaw=45`))).toBe(quality);
	});

	it.each(["", "?q=", "?q=ultra", "?q=HIGH"])("defaults to mid for %s", (query) => {
		expect(readQuality(new URLSearchParams(query))).toBe("mid");
	});

	it("uses the specified resolution scales and enables shadows and effects only at high quality", () => {
		expect(Object.values(QUALITY).map(({ scale, shadows, effects }) => [scale, shadows, effects])).toEqual([
			[0.5, false, false],
			[0.75, false, false],
			[1, true, true],
		]);
	});
});
