import { beforeAll, describe, expect, it } from "vite-plus/test";
import { DungeonView } from "../../src/client/game/dungeon/DungeonView.ts";
import type { Pos } from "../../src/client/game/dungeon/floor.ts";
import { CORRIDOR, art, emptyRun, look, stateOf, tileStates } from "./dungeonView.ts";

// 壁を消す条件(AGENTS.md「迷宮の壁は、見えている床を隠すものだけ消す」)と、床の 3 つの明るさ。

const { tx } = CORRIDOR;
const at = (tz: number, column: number = tx): Pos => ({ tx: column, tz });
/** 通路の南の突き当たり(手前の壁)と、その両隣(手前の壁の角)。 */
const FRONT = at(CORRIDOR.south + 1);
const CORNERS = [at(CORRIDOR.south + 1, tx - 1), at(CORRIDOR.south + 1, tx + 1)];
/** 通路の北の突き当たり。床はその南にある。 */
const NORTH_END = at(CORRIDOR.north - 1);
const SIDE_WALL = at(10, tx - 1);

let loadedArt: Awaited<ReturnType<typeof art>>;

beforeAll(async () => {
	loadedArt = await art();
});

function build(visible: readonly Pos[], remembered: readonly Pos[] = []) {
	const run = emptyRun();
	look(run, visible, remembered);
	const view = new DungeonView(loadedArt);
	view.build(run);
	return {
		run,
		view,
		walls: () => tileStates(view, run.plan, "tops"),
		floor: () => tileStates(view, run.plan, "floor"),
	};
}

describe("the walls of a dungeon floor", () => {
	it("has one wall on every tile of rock that touches the floor, and a floor on every open tile", () => {
		const { walls, floor } = build([]);
		const open = CORRIDOR.south - CORRIDOR.north + 1;
		expect(floor().size).toBe(open);
		// 通路の両側と、両端の 3 マスずつ。
		expect(walls().size).toBe(open * 2 + 3 * 2);
	});

	it("draws no wall at all where the hero has seen nothing", () => {
		const { walls } = build([]);
		for (const state of walls().values()) {
			expect(state.solid).toBe(0);
			expect(state.light).toBe(0);
		}
	});

	it("takes away the wall in front of floor the hero sees, and the corners with it", () => {
		const { walls } = build([at(CORRIDOR.south)]);
		expect(stateOf(walls(), FRONT).solid).toBe(0);
		for (const corner of CORNERS) expect(stateOf(walls(), corner).solid).toBe(0);
	});

	it("takes away a wall with seen floor up to six tiles straight behind it", () => {
		const { walls } = build([at(FRONT.tz - 6)], [at(CORRIDOR.south)]);
		expect(stateOf(walls(), FRONT).solid).toBe(0);
	});

	it("keeps a wall up when the floor straight behind it is further than six tiles", () => {
		const { walls } = build([at(FRONT.tz - 7)], [at(CORRIDOR.south)]);
		expect(stateOf(walls(), FRONT).solid).toBe(1);
	});

	it("keeps the walls to the side and the wall at the far end of the floor up", () => {
		const { walls } = build([at(CORRIDOR.north), at(10)]);
		expect(stateOf(walls(), NORTH_END).solid).toBe(1);
		expect(stateOf(walls(), SIDE_WALL).solid).toBe(1);
		expect(stateOf(walls(), at(10, tx + 1)).solid).toBe(1);
	});

	it("takes a wall away only in front of floor in view, not floor that is only remembered", () => {
		const { walls } = build([], [at(CORRIDOR.south)]);
		// 見てはいないが覚えている床の手前の壁は、立ったまま(覚えている濃さで)描かれる。
		expect(stateOf(walls(), FRONT).solid).toBe(1);
		expect(stateOf(walls(), FRONT).light).toBeCloseTo(0.3);
	});

	it("draws a wall as brightly as the best-known floor it touches", () => {
		const { walls } = build([at(10)], [at(11)]);
		// (4, 10) は見えている床に、(4, 12) は覚えている床にだけ触れる。
		expect(stateOf(walls(), SIDE_WALL).light).toBe(1);
		expect(stateOf(walls(), at(12, tx - 1)).light).toBeCloseTo(0.3);
		expect(stateOf(walls(), at(14, tx - 1)).solid).toBe(0);
	});

	it("changes which walls are taken away when the hero moves and sees something else", () => {
		const { run, view, walls } = build([at(CORRIDOR.south)]);
		expect(stateOf(walls(), FRONT).solid).toBe(0);
		look(run, [at(10)]);
		view.sync(run, true);
		// 南の突き当たりは覚えているだけの床になり、その手前の壁はまた立つ。
		expect(stateOf(walls(), FRONT).solid).toBe(1);
		expect(stateOf(walls(), FRONT).light).toBeCloseTo(0.3);
		look(run, [at(CORRIDOR.south)]);
		view.sync(run, true);
		expect(stateOf(walls(), FRONT).solid).toBe(0);
	});
});

describe("the floor of a dungeon floor", () => {
	it("is lit and glows differently when seen now, remembered, or not seen", () => {
		const { floor } = build([at(10)], [at(11)]);
		const seenNow = stateOf(floor(), at(10));
		const remembered = stateOf(floor(), at(11));
		const unseen = stateOf(floor(), at(12));
		expect(seenNow).toEqual({ light: 1, glow: 1, solid: 1 });
		expect(remembered.light).toBeCloseTo(0.3);
		expect(remembered.glow).toBeCloseTo(1.4);
		expect(unseen).toEqual({ light: 0, glow: 0, solid: 1 });
	});
});
