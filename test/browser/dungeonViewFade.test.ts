import { beforeAll, describe, expect, it } from "vite-plus/test";
import { DungeonView } from "../../src/client/game/dungeon/DungeonView.ts";
import type { Pos } from "../../src/client/game/dungeon/floor.ts";
import { CORRIDOR, art, emptyRun, look, stateOf, tileStates } from "./dungeonView.ts";

// 切り替えはぱっと出し入れせず、update のたびに目標へ近づく。時間は引数で渡す(本物の時計は待たない)。

const FLOOR_TILE: Pos = { tx: CORRIDOR.tx, tz: 10 };
const WALL_TILE: Pos = { tx: CORRIDOR.tx - 1, tz: 10 };

let loadedArt: Awaited<ReturnType<typeof art>>;

beforeAll(async () => {
	loadedArt = await art();
});

/** 何も見えていない階を組み、床の 1 マスが見えるようにして、まだ動かしていない状態にする。 */
function startFading() {
	const run = emptyRun();
	const view = new DungeonView(loadedArt);
	view.build(run);
	look(run, [FLOOR_TILE]);
	view.sync(run);
	const floor = () => stateOf(tileStates(view, run.plan, "floor"), FLOOR_TILE);
	const wall = () => stateOf(tileStates(view, run.plan, "tops"), WALL_TILE);
	const tick = (seconds: number) => {
		view.update(seconds, 0, run, 0, 0);
	};
	return { run, view, floor, wall, tick };
}

describe("the fading of tiles", () => {
	it("does not change a tile until time passes", () => {
		const { floor, wall } = startFading();
		expect(floor()).toEqual({ light: 0, glow: 0, solid: 1 });
		expect(wall().solid).toBe(0);
	});

	it("moves a little towards the goal on every update, staying between the two", () => {
		const { floor, wall, tick } = startFading();
		tick(0.1);
		const first = floor();
		expect(first.light).toBeGreaterThan(0);
		expect(first.light).toBeLessThan(1);
		expect(first.glow).toBeGreaterThan(0);
		expect(first.glow).toBeLessThan(1);
		expect(wall().solid).toBeGreaterThan(0);
		expect(wall().solid).toBeLessThan(1);
		tick(0.1);
		expect(floor().light).toBeGreaterThan(first.light);
		expect(floor().light).toBeLessThan(1);
	});

	it("moves further for a longer step", () => {
		const slow = startFading();
		const fast = startFading();
		slow.tick(0.05);
		fast.tick(0.15);
		expect(fast.floor().light).toBeGreaterThan(slow.floor().light);
	});

	it("stops at the goal after enough time and then does not change again", () => {
		const { floor, wall, tick } = startFading();
		tick(10);
		expect(floor()).toEqual({ light: 1, glow: 1, solid: 1 });
		expect(wall().solid).toBe(1);
		tick(0.1);
		tick(5);
		expect(floor()).toEqual({ light: 1, glow: 1, solid: 1 });
		expect(wall().solid).toBe(1);
	});

	it("fades back down, staying between the two, when the tile goes out of sight", () => {
		const { run, view, floor, wall, tick } = startFading();
		tick(10);
		run.seen = run.seen.map(() => false);
		look(run, []);
		view.sync(run);
		tick(0.1);
		expect(floor().light).toBeGreaterThan(0);
		expect(floor().light).toBeLessThan(1);
		expect(wall().solid).toBeGreaterThan(0);
		expect(wall().solid).toBeLessThan(1);
		tick(10);
		expect(floor()).toEqual({ light: 0, glow: 0, solid: 1 });
		expect(wall().solid).toBe(0);
	});

	it("passes through the remembered glow, which is above one, on the way to being remembered", () => {
		const { run, view, floor, tick } = startFading();
		tick(10);
		look(run, [], [FLOOR_TILE]);
		view.sync(run);
		tick(0.1);
		// 光の受け方は 1 から 0.3 へ下がり、自分で光る量は 1 から 1.4 へ上がる。
		expect(floor().light).toBeLessThan(1);
		expect(floor().light).toBeGreaterThan(0.3);
		expect(floor().glow).toBeGreaterThan(1);
		expect(floor().glow).toBeLessThan(1.4);
		tick(10);
		expect(floor().light).toBeCloseTo(0.3);
		expect(floor().glow).toBeCloseTo(1.4);
	});

	it("jumps straight to the goal when the view is synced at once", () => {
		const { run, view, floor, wall } = startFading();
		view.sync(run, true);
		expect(floor()).toEqual({ light: 1, glow: 1, solid: 1 });
		expect(wall().solid).toBe(1);
	});

	it("shows the goal at once when the floor is built", () => {
		const run = emptyRun();
		look(run, [FLOOR_TILE]);
		const view = new DungeonView(loadedArt);
		view.build(run);
		expect(stateOf(tileStates(view, run.plan, "floor"), FLOOR_TILE)).toEqual({ light: 1, glow: 1, solid: 1 });
	});
});
