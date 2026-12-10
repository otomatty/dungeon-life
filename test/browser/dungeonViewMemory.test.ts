import { PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { afterEach, beforeAll, describe, expect, it } from "vite-plus/test";
import { DungeonView } from "../../src/client/game/dungeon/DungeonView.ts";
import type { Pos } from "../../src/client/game/dungeon/floor.ts";
import { CORRIDOR, art, emptyRun, look } from "./dungeonView.ts";

// 階を作り直しても、ジオメトリやテクスチャが GPU に残り続けないこと。

const at = (tz: number): Pos => ({ tx: CORRIDOR.tx, tz });

let loadedArt: Awaited<ReturnType<typeof art>>;
let renderer: WebGLRenderer | null = null;

beforeAll(async () => {
	loadedArt = await art();
});

afterEach(() => {
	renderer?.dispose();
	renderer?.forceContextLoss();
	renderer = null;
});

function stage() {
	renderer = new WebGLRenderer();
	renderer.setSize(64, 64);
	const scene = new Scene();
	const camera = new PerspectiveCamera(40, 1, 0.1, 100);
	camera.position.set(0, 3, 12);
	camera.lookAt(0, 0, 0);
	const view = new DungeonView(loadedArt);
	scene.add(view.object);
	const { info } = renderer;
	return {
		view,
		render: () => renderer?.render(scene, camera),
		memory: () => ({ geometries: info.memory.geometries, textures: info.memory.textures }),
	};
}

/** 魔物も宝箱も見えている階。魔物と宝箱の絵も描かれるようにする。 */
function crowdedRun() {
	const run = emptyRun();
	look(run, [at(8), at(9), at(10), at(11), at(12)]);
	run.mobs = [
		{ id: 1, ...at(9), kind: "slime", hp: 5, maxHp: 5, attack: 1, awake: true, energy: 0 },
		{ id: 2, ...at(11), kind: "mimic", hp: 5, maxHp: 5, attack: 1, awake: false, energy: 0 },
	];
	run.chests = [{ ...at(8), opened: false }];
	return run;
}

describe("rebuilding a dungeon floor", () => {
	it("does not pile up geometries or textures however often the floor is built again", () => {
		const { view, render, memory } = stage();
		const run = crowdedRun();
		view.build(run);
		render();
		const first = memory();
		expect(first.geometries).toBeGreaterThan(0);
		for (let times = 0; times < 4; times++) {
			view.build(run);
			render();
		}
		expect(memory()).toEqual(first);
	});

	it("gives back the geometry of a monster that is gone", () => {
		const { view, render, memory } = stage();
		const run = crowdedRun();
		view.build(run);
		render();
		const first = memory();
		run.mobs = run.mobs.slice(1);
		view.sync(run);
		render();
		expect(memory().geometries).toBe(first.geometries - 1);
	});

	it("gives back the picture of a chest when it is opened and drawn as an open one", () => {
		const { view, render, memory } = stage();
		const run = crowdedRun();
		view.build(run);
		render();
		const first = memory();
		for (const chest of run.chests) chest.opened = true;
		view.sync(run);
		render();
		// 開いた宝箱の絵のテクスチャが 1 枚増えるだけで、閉じた方のジオメトリは返される。
		expect(memory().geometries).toBe(first.geometries);
		expect(memory().textures).toBe(first.textures + 1);
	});

	it("gives back what it used when the next floor is built after the hero came down the stairs", () => {
		const { view, render, memory } = stage();
		const run = crowdedRun();
		view.build(run);
		render();
		const first = memory();
		run.mobs = [];
		run.chests = [];
		view.build(run);
		render();
		view.build(crowdedRun());
		render();
		expect(memory()).toEqual(first);
	});
});
