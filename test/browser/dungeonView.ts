import { BufferAttribute, BufferGeometry, Mesh, type Object3D } from "three";
import { loadArt, type Art } from "../../src/client/game/art.ts";
import { DungeonView } from "../../src/client/game/dungeon/DungeonView.ts";
import type { FloorPlan, Pos } from "../../src/client/game/dungeon/floor.ts";
import { Run } from "../../src/client/game/dungeon/run.ts";

// 迷宮の描画のテストで使う道具。種を固定した `Run` に、形のわかった小さな階を差し込んで使う。

let loaded: Promise<Art> | null = null;

/** 絵はファイルごとに 1 回だけ読み込んで使い回す。 */
export function art(): Promise<Art> {
	loaded ??= loadArt();
	return loaded;
}

export const WIDTH = 12;
export const DEPTH = 24;
/** 縦の通路。北の端のすぐ南から、南の端のすぐ北まで。 */
export const CORRIDOR = { tx: 5, north: 2, south: 20 } as const;

/**
 * 幅 1 の通路が南北に 1 本だけ通る階。通路の北の突き当たり(5, 1)は壁、南の突き当たり(5, 21)は手前の壁、
 * その両隣(4, 21)と(6, 21)は手前の壁の角になる。通路の両側は横の壁。
 */
export function corridorPlan(): FloorPlan {
	const open = Array.from({ length: WIDTH * DEPTH }, () => false);
	for (let tz = CORRIDOR.north; tz <= CORRIDOR.south; tz++) open[tz * WIDTH + CORRIDOR.tx] = true;
	return {
		floor: 1,
		width: WIDTH,
		depth: DEPTH,
		open,
		rooms: [],
		start: { tx: CORRIDOR.tx, tz: CORRIDOR.north },
		stairs: { tx: CORRIDOR.tx, tz: CORRIDOR.south },
		torches: [],
		monsters: [],
		chests: [],
		boss: false,
	};
}

/** 何も見えていない、魔物も宝箱もない `Run`。階の形は `plan` に差し替える。 */
export function emptyRun(plan: FloorPlan = corridorPlan()): Run {
	const run = new Run(5);
	run.plan = plan;
	run.mobs = [];
	run.chests = [];
	run.gate = null;
	run.seen = Array.from({ length: plan.width * plan.depth }, () => false);
	run.visible = run.seen.slice();
	Object.assign(run.hero, plan.start);
	return run;
}

/** いま見えている床を `tiles` にする。`remembered` は、見えてはいないが見たことがある床。 */
export function look(run: Run, tiles: readonly Pos[], remembered: readonly Pos[] = []): void {
	run.visible = run.visible.map(() => false);
	for (const { tx, tz } of tiles) {
		run.visible[tz * run.plan.width + tx] = true;
		run.seen[tz * run.plan.width + tx] = true;
	}
	for (const { tx, tz } of remembered) run.seen[tz * run.plan.width + tx] = true;
}

export interface TileState {
	/** 光の受け方。 */
	light: number;
	/** 自分で光る量。 */
	glow: number;
	/** 壁の濃さ(床はいつも 1)。 */
	solid: number;
}

/**
 * 描かれている面の頂点の色から、マスごとの状態を読む(色の赤・緑・アルファが光・自分で光る量・濃さ)。
 * `surface`: "floor" は床の面、"tops" は壁の上の面。1 マスに面が 1 枚ずつあるものだけを読む。
 */
export function tileStates(view: DungeonView, plan: FloorPlan, surface: "floor" | "tops"): Map<string, TileState> {
	const states = new Map<string, TileState>();
	view.object.traverse((child: Object3D) => {
		if (!(child instanceof Mesh)) return;
		const geometry: unknown = child.geometry;
		if (!(geometry instanceof BufferGeometry)) return;
		const position: unknown = geometry.getAttribute("position");
		const color: unknown = geometry.getAttribute("color");
		if (!(position instanceof BufferAttribute) || !(color instanceof BufferAttribute)) return;
		if (position.count % 4 !== 0) return;
		const y = position.getY(0);
		if (surface === "floor" ? y !== 0 : y < 1) return;
		for (let face = 0; face < position.count / 4; face++) {
			const corner = face * 4;
			const x = (position.getX(corner) + position.getX(corner + 2)) / 2;
			const z = (position.getZ(corner) + position.getZ(corner + 2)) / 2;
			const tx = Math.floor(x + plan.width / 2);
			const tz = Math.floor(z + plan.depth / 2);
			states.set(`${tx},${tz}`, {
				light: color.getX(corner),
				glow: color.getY(corner),
				solid: color.getW(corner),
			});
		}
	});
	return states;
}

export function stateOf(states: ReadonlyMap<string, TileState>, tile: Pos): TileState {
	const state = states.get(`${tile.tx},${tile.tz}`);
	if (state === undefined) throw new Error(`マス (${tile.tx}, ${tile.tz}) の面がありません。`);
	return state;
}

/** 床の上に立つ絵(魔物・宝箱)のうち、マス `tile` にあるもの。 */
export function spritesAt(view: DungeonView, tile: Pos): Mesh[] {
	const { x, z } = view.worldOf(tile);
	return view.object.children.filter(
		(child): child is Mesh =>
			child instanceof Mesh && Math.abs(child.position.x - x) < 0.01 && Math.abs(child.position.z - z - 0.2) < 0.6,
	);
}
