import { describe, expect, it } from "vite-plus/test";
import { TEXT } from "../src/client/game/content.ts";
import { biomeOf, DUNGEON } from "../src/client/game/dungeon/content.ts";

describe("game text", () => {
	it("says what the hero gathered in the fields and how much gold came home", () => {
		expect(TEXT.escaped(37)).toBe("町へ戻った。37Gを持ち帰った。");
		expect(TEXT.cleared(81)).toBe("苔むす遺跡を踏破した！ 81Gを持ち帰った。");
		expect(TEXT.gathered("stone")).toBe("石 +1");
		expect(TEXT.dead(0)).toBe("力尽きて町へ運ばれた。道具を失い、持ち帰れたのは0Gだけだった。");
	});
});

describe("dungeon biomes", () => {
	it("changes from mossy ruins to burial vaults after the first boss floor", () => {
		expect(biomeOf(1)).toBe("moss");
		expect(biomeOf(5)).toBe("moss");
		expect(biomeOf(6)).toBe("crypt");
		expect(biomeOf(DUNGEON.floors)).toBe("crypt");
	});
});
