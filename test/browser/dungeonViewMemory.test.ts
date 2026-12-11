import { PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { afterEach, beforeAll, describe, expect, it } from "vite-plus/test";
import { DungeonView } from "../../src/client/game/dungeon/DungeonView.ts";
import {
	BIOMES,
	biomeOf,
	DUNGEON,
	DUNGEON_TEXT,
	ITEMS,
	MOBS,
	type Biome,
} from "../../src/client/game/dungeon/content.ts";
import type { Pos } from "../../src/client/game/dungeon/floor.ts";
import { Run } from "../../src/client/game/dungeon/run.ts";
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
		camera,
		renderer,
		view,
		render: () => renderer?.render(scene, camera),
		memory: () => ({ geometries: info.memory.geometries, textures: info.memory.textures }),
	};
}

function generatedStage(biomes: readonly Biome[]) {
	const stageForFloor = stage();
	const { camera, renderer: webgl } = stageForFloor;
	// 生成された階のどこに見えている物があっても描画する。
	camera.position.set(0, 58, 30);
	camera.lookAt(0, 0, 0);
	// 初めて使う共有の絵が数を変えないように先に載せる。魔物ごとの複製は描画に任せる。
	for (const biome of new Set(biomes)) {
		const { floor, wall, dark } = loadedArt.dungeon[biome];
		for (const texture of [floor, wall, dark]) webgl.initTexture(texture);
	}
	const { chest, chestOpen, torch, stairs, entrance, gate } = loadedArt.sprites;
	for (const { texture } of [chest, chestOpen, torch, stairs, entrance, gate]) webgl.initTexture(texture);
	for (const { frames, texture } of Object.values(loadedArt.mobs)) {
		if (frames === 1) webgl.initTexture(texture);
	}
	return stageForFloor;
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

	it("uses the same GPU memory on each generated floor on the second descent", () => {
		const floors = Array.from({ length: DUNGEON.floors }, (_unused, index) => index + 1);
		const { view, render, memory } = generatedStage(floors.map((floor) => biomeOf(floor)));
		const draw = (floor: number) => {
			view.build(new Run(7, floor));
			render();
			return memory();
		};
		const first = floors.map((floor) => draw(floor));
		for (const [index, floor] of floors.entries()) {
			expect(draw(floor), `floor ${floor}`).toEqual(first[index]);
		}
	});

	it("uses the same GPU memory on a generated floor after cycling through every biome", () => {
		const { view, render, memory } = generatedStage(BIOMES);
		const run = new Run(7);
		const draw = (biome: Biome) => {
			view.build(run, biome);
			render();
			return memory();
		};
		const first = BIOMES.map((biome) => draw(biome));
		for (const [index, biome] of BIOMES.entries()) {
			expect(draw(biome), `biome ${biome}`).toEqual(first[index]);
		}
	});

	it("returns to the next floor's GPU memory after opening a chest and defeating a monster", () => {
		const { view, render, memory } = generatedStage([biomeOf(1), biomeOf(2)]);
		const run = new Run(27);
		// 入口のジオメトリは階をまたいで使うので、先に描いておく。
		view.build(run);
		render();
		const next = new Run(27, 2);
		view.build(next);
		render();
		const first = memory();

		view.build(run);
		render();
		const step = (direction: Parameters<Run["step"]>[0]) => {
			expect(run.step(direction)).toBe(true);
			view.sync(run);
			render();
		};
		step("down");
		for (let tile = 0; tile < 7; tile++) step("right");
		step("up");
		step("right");
		expect(run.events).toContainEqual({ type: "say", text: DUNGEON_TEXT.openedChest(35, ITEMS.bread.name) });
		step("up");
		step("up");
		expect(run.events).toContainEqual({ type: "say", text: DUNGEON_TEXT.defeatedMob(MOBS.slime.name) });

		view.build(next);
		render();
		expect(memory(), "floor 2 after playing floor 1").toEqual(first);
	});
});
