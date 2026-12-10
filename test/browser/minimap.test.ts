import { describe, expect, it } from "vite-plus/test";
import { isOpen } from "../../src/client/game/dungeon/floor.ts";
import { Run } from "../../src/client/game/dungeon/run.ts";
import { Ui } from "../../src/client/ui.ts";
import { byId, usePage } from "./page.ts";

// ui.ts の MAP_TILE と MAP_RIM(キャンバスの 1 マスの大きさと縁)。
const TILE = 6;
const RIM = 3;

// ui.ts の MAP_COLORS。
const COLORS = {
	floorSeen: [0x86, 0xe6, 0xf2],
	floorRemembered: [0x2f, 0x87, 0x99],
	hero: [0xff, 0xff, 0xff],
	mob: [0xff, 0x4b, 0x3a],
	chest: [0xff, 0xb5, 0x2e],
	stairs: [0xff, 0xe1, 0x4d],
	exit: [0xf4, 0xeb, 0xd0],
	gate: [0xb9, 0xa6, 0xff],
} as const;

type Tile = { tx: number; tz: number };

/** 怪物も宝箱も何も見えていない、1 階の小さな状況。 */
function emptyRun(): Run {
	const run = new Run(5);
	run.mobs = [];
	run.chests = [];
	run.seen = run.seen.map(() => false);
	run.visible = run.visible.map(() => false);
	return run;
}

/** 入口でも階段でもない、歩ける床のマスを順に返す。 */
function freeTiles(run: Run, count: number): Tile[] {
	const { plan } = run;
	const found: Tile[] = [];
	for (let tz = 0; tz < plan.depth && found.length < count; tz++) {
		for (let tx = 0; tx < plan.width && found.length < count; tx++) {
			const onStart = tx === plan.start.tx && tz === plan.start.tz;
			const onStairs = tx === plan.stairs.tx && tz === plan.stairs.tz;
			if (isOpen(plan, tx, tz) && !onStart && !onStairs) found.push({ tx, tz });
		}
	}
	return found;
}

function mark(run: Run, tile: Tile, how: { seen: boolean; visible: boolean }): void {
	run.seen[tile.tz * run.plan.width + tile.tx] = how.seen;
	run.visible[tile.tz * run.plan.width + tile.tx] = how.visible;
}

const canvas = () => byId("minimap-canvas", HTMLCanvasElement);

/** マスの中の位置(ox, oz はマスの左上からの画素数。既定はまん中)の色。 */
function pixel(tile: Tile, ox = TILE / 2, oz = TILE / 2): number[] {
	const context = canvas().getContext("2d");
	if (context === null) throw new Error("2D の描画面がありません。");
	const { data } = context.getImageData(RIM + tile.tx * TILE + ox, RIM + tile.tz * TILE + oz, 1, 1);
	return [data[0] ?? -1, data[1] ?? -1, data[2] ?? -1, data[3] ?? -1];
}

const opaque = (color: readonly number[]) => [...color, 255];

describe("the map", () => {
	usePage();

	it("is sized to the floor and its rim", () => {
		const run = emptyRun();
		new Ui().drawMap(run);
		expect(canvas().width).toBe(run.plan.width * TILE + RIM * 2);
		expect(canvas().height).toBe(run.plan.depth * TILE + RIM * 2);
	});

	it("draws nothing for tiles the hero has not seen", () => {
		const run = emptyRun();
		const [tile] = freeTiles(run, 1);
		if (tile === undefined) throw new Error("床がありません。");
		new Ui().drawMap(run);
		expect(pixel(tile)[3]).toBe(0);
	});

	it("draws the floor in view brighter than the floor only remembered", () => {
		const run = emptyRun();
		const [inView, remembered] = freeTiles(run, 2);
		if (inView === undefined || remembered === undefined) throw new Error("床が足りません。");
		mark(run, inView, { seen: true, visible: true });
		mark(run, remembered, { seen: true, visible: false });
		new Ui().drawMap(run);
		expect(pixel(inView, 1, 1)).toEqual(opaque(COLORS.floorSeen));
		expect(pixel(remembered, 1, 1)).toEqual(opaque(COLORS.floorRemembered));
	});

	it("outlines the floor with a dark rim", () => {
		const run = emptyRun();
		const [tile] = freeTiles(run, 1);
		if (tile === undefined) throw new Error("床がありません。");
		mark(run, tile, { seen: true, visible: true });
		new Ui().drawMap(run);
		const rim = pixel(tile, -1, 1);
		expect(rim[3]).toBeGreaterThan(0);
		expect(rim[3]).toBeLessThan(255);
		expect(rim[0]).toBeLessThan(20);
	});

	it("draws the hero as a white dot", () => {
		const run = emptyRun();
		new Ui().drawMap(run);
		expect(pixel(run.hero)).toEqual(opaque(COLORS.hero));
	});

	it("draws a closed chest that has been seen, and not one that is open or unseen", () => {
		const run = emptyRun();
		const [shut, open, unseen] = freeTiles(run, 3);
		if (shut === undefined || open === undefined || unseen === undefined) throw new Error("床が足りません。");
		run.chests = [
			{ ...shut, opened: false },
			{ ...open, opened: true },
			{ ...unseen, opened: false },
		];
		mark(run, shut, { seen: true, visible: true });
		mark(run, open, { seen: true, visible: true });
		new Ui().drawMap(run);
		expect(pixel(shut)).toEqual(opaque(COLORS.chest));
		expect(pixel(open)).not.toEqual(opaque(COLORS.chest));
		expect(pixel(unseen)[3]).toBe(0);
	});

	it("draws a monster the hero sees right now as a red dot", () => {
		const run = emptyRun();
		const [tile] = freeTiles(run, 1);
		if (tile === undefined) throw new Error("床がありません。");
		run.mobs = [{ id: 1, ...tile, kind: "slime", hp: 5, maxHp: 5, attack: 1, awake: true, energy: 0 }];
		mark(run, tile, { seen: true, visible: true });
		new Ui().drawMap(run);
		expect(pixel(tile)).toEqual(opaque(COLORS.mob));
	});

	it("does not draw a monster that is out of sight, even on a remembered tile", () => {
		const run = emptyRun();
		const [tile] = freeTiles(run, 1);
		if (tile === undefined) throw new Error("床がありません。");
		run.mobs = [{ id: 1, ...tile, kind: "slime", hp: 5, maxHp: 5, attack: 1, awake: true, energy: 0 }];
		mark(run, tile, { seen: true, visible: false });
		new Ui().drawMap(run);
		expect(pixel(tile)).toEqual(opaque(COLORS.floorRemembered));
	});

	it("draws a mimic that has not stirred like a chest, and only once its tile has been seen", () => {
		const run = emptyRun();
		const [seenTile, hiddenTile] = freeTiles(run, 2);
		if (seenTile === undefined || hiddenTile === undefined) throw new Error("床が足りません。");
		run.mobs = [
			{ id: 1, ...seenTile, kind: "mimic", hp: 5, maxHp: 5, attack: 1, awake: false, energy: 0 },
			{ id: 2, ...hiddenTile, kind: "mimic", hp: 5, maxHp: 5, attack: 1, awake: false, energy: 0 },
		];
		mark(run, seenTile, { seen: true, visible: false });
		new Ui().drawMap(run);
		expect(pixel(seenTile)).toEqual(opaque(COLORS.chest));
		expect(pixel(hiddenTile)[3]).toBe(0);
	});

	it("draws a mimic that has woken as a monster", () => {
		const run = emptyRun();
		const [tile] = freeTiles(run, 1);
		if (tile === undefined) throw new Error("床がありません。");
		run.mobs = [{ id: 1, ...tile, kind: "mimic", hp: 5, maxHp: 5, attack: 1, awake: true, energy: 0 }];
		mark(run, tile, { seen: true, visible: true });
		new Ui().drawMap(run);
		expect(pixel(tile)).toEqual(opaque(COLORS.mob));
	});

	it("draws a boss larger than other monsters", () => {
		const run = emptyRun();
		const [small, big] = freeTiles(run, 2);
		if (small === undefined || big === undefined) throw new Error("床が足りません。");
		run.mobs = [
			{ id: 1, ...small, kind: "slime", hp: 5, maxHp: 5, attack: 1, awake: true, energy: 0 },
			{ id: 2, ...big, kind: "kingSlime", hp: 5, maxHp: 5, attack: 1, awake: true, energy: 0 },
		];
		mark(run, small, { seen: true, visible: true });
		mark(run, big, { seen: true, visible: true });
		new Ui().drawMap(run);
		// 小さな点は縁の画素まで届かず、ボスは届く。
		expect(pixel(small, 0, 0)).not.toEqual(opaque(COLORS.mob));
		expect(pixel(big, 0, 0)).toEqual(opaque(COLORS.mob));
	});

	it("draws the stairs down once they have been seen, with a notch cut out", () => {
		const run = emptyRun();
		const { stairs } = run.plan;
		mark(run, stairs, { seen: true, visible: true });
		new Ui().drawMap(run);
		expect(pixel(stairs, 4, 4)).toEqual(opaque(COLORS.stairs));
		expect(pixel(stairs, 1, 1)).not.toEqual(opaque(COLORS.stairs));
	});

	it("does not draw stairs that have not been seen", () => {
		const run = emptyRun();
		new Ui().drawMap(run);
		expect(pixel(run.plan.stairs)[3]).toBe(0);
	});

	it("draws the way out on the first floor as a doorway", () => {
		const run = emptyRun();
		const { start } = run.plan;
		// 主人公が入口の上に立っていると点で隠れるので、よそへ移す。
		const [away] = freeTiles(run, 1);
		if (away === undefined) throw new Error("床がありません。");
		Object.assign(run.hero, away);
		mark(run, start, { seen: true, visible: true });
		new Ui().drawMap(run);
		expect(pixel(start, 1, 1)).toEqual(opaque(COLORS.exit));
		expect(pixel(start, 3, 3)).not.toEqual(opaque(COLORS.exit));
	});

	it("draws the gate home as a violet diamond", () => {
		const run = emptyRun();
		const [tile] = freeTiles(run, 1);
		if (tile === undefined) throw new Error("床がありません。");
		run.gate = tile;
		mark(run, tile, { seen: true, visible: true });
		new Ui().drawMap(run);
		expect(pixel(tile)).toEqual(opaque(COLORS.gate));
	});

	it("is cleared and redrawn every time", () => {
		const run = emptyRun();
		const [tile] = freeTiles(run, 1);
		if (tile === undefined) throw new Error("床がありません。");
		const ui = new Ui();
		mark(run, tile, { seen: true, visible: true });
		ui.drawMap(run);
		expect(pixel(tile, 1, 1)).toEqual(opaque(COLORS.floorSeen));
		mark(run, tile, { seen: false, visible: false });
		ui.drawMap(run);
		expect(pixel(tile, 1, 1)[3]).toBe(0);
	});
});
