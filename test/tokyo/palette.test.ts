import { expect, it } from "vitest";
import { quantizeBuilding } from "../../prototypes/shibuya/src/shared/palette.ts";

function colors(pixels: Uint8Array): string[] {
	return Array.from({ length: pixels.length / 3 }, (_, i) => pixels.subarray(i * 3, i * 3 + 3).join(","));
}

it("limits the whole building to 24 colors and maps each RGB consistently across face and pixel order", () => {
	const original = Array.from({ length: 80 }, (_, i) => [i * 3, (i * 19) % 256, (i * 43) % 256]);
	const first = Uint8Array.from(original.slice(0, 40).flat());
	const second = Uint8Array.from(original.slice(40).flat());
	const reversed = Uint8Array.from(original.toReversed().flat());
	quantizeBuilding([first, second]);
	quantizeBuilding([reversed]);
	const result = [...colors(first), ...colors(second)];
	expect(new Set(result).size).toBe(24);
	expect(colors(reversed).toReversed()).toEqual(result);
});

it("stretches the 2nd and 98th brightness percentiles while clipping outliers", () => {
	const levels = [
		0,
		...Array.from({ length: 33 }, () => 60),
		...Array.from({ length: 33 }, () => 100),
		...Array.from({ length: 33 }, () => 140),
		255,
	];
	const pixels = Uint8Array.from(levels.flatMap((value) => [value, value, value]));
	quantizeBuilding([pixels]);
	const result = colors(pixels);
	expect(result[0]).toBe("0,0,0");
	expect(result[1]).toBe("0,0,0");
	expect(result[34]).toBe("128,128,128");
	expect(result[67]).toBe("255,255,255");
	expect(result[100]).toBe("255,255,255");
});

it("boosts saturation when all pixels have the same brightness", () => {
	const pixels = Uint8Array.of(110, 100, 90, 110, 100, 90);
	quantizeBuilding([pixels]);
	expect(Array.from(pixels)).toEqual([112, 100, 87, 112, 100, 87]);
});
