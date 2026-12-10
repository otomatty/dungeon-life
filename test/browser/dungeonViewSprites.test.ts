import { Mesh, PointLight, Texture } from "three";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { MOBS } from "../../src/client/game/dungeon/content.ts";
import { DungeonView } from "../../src/client/game/dungeon/DungeonView.ts";
import type { Pos } from "../../src/client/game/dungeon/floor.ts";
import type { Mob, Run } from "../../src/client/game/dungeon/run.ts";
import { CORRIDOR, art, corridorPlan, emptyRun, look } from "./dungeonView.ts";

// 魔物・宝箱・エフェクト・灯りの表示。

const { tx } = CORRIDOR;
const at = (tz: number): Pos => ({ tx, tz });

let loadedArt: Awaited<ReturnType<typeof art>>;

beforeAll(async () => {
	loadedArt = await art();
});

function mob(id: number, tile: Pos, kind: Mob["kind"] = "slime", awake = true): Mob {
	return { id, ...tile, kind, hp: 5, maxHp: 5, attack: 1, awake, energy: 0 };
}

function setup(visible: readonly Pos[], remembered: readonly Pos[] = []) {
	const run = emptyRun();
	look(run, visible, remembered);
	const view = new DungeonView(loadedArt);
	view.build(run);
	return { run, view };
}

/** 絵の板のうち、世界の位置が (x, z) のもの。 */
function meshAt(view: DungeonView, x: number, z: number): Mesh | undefined {
	return view.object.children.find(
		(child): child is Mesh =>
			child instanceof Mesh && Math.abs(child.position.x - x) < 0.001 && Math.abs(child.position.z - z) < 0.001,
	);
}

function mapOf(mesh: Mesh | undefined): Texture | null {
	if (mesh === undefined) throw new Error("絵がありません。");
	const { material } = mesh;
	return !Array.isArray(material) && "map" in material && material.map instanceof Texture ? material.map : null;
}

function sprite(view: DungeonView, tile: Pos, depth = 0): Mesh | undefined {
	const { x, z } = view.worldOf(tile);
	return meshAt(view, x, z + depth);
}

function sync(view: DungeonView, run: Run, visible: readonly Pos[], remembered: readonly Pos[] = []) {
	look(run, visible, remembered);
	view.sync(run, true);
}

describe("monsters on a dungeon floor", () => {
	it("shows only the monsters on tiles the hero sees right now", () => {
		const { run, view } = setup([at(10)], [at(12)]);
		run.mobs = [mob(1, at(10)), mob(2, at(12)), mob(3, at(14))];
		view.sync(run);
		expect(view.headOf(1)).not.toBeNull();
		// 覚えているだけの床と、見たことのない床の魔物は出ない。
		expect(view.headOf(2)).toBeNull();
		expect(view.headOf(3)).toBeNull();
	});

	it("shows a monster that comes into view and hides it again when it goes out", () => {
		const { run, view } = setup([]);
		run.mobs = [mob(1, at(10))];
		view.sync(run);
		expect(view.headOf(1)).toBeNull();
		sync(view, run, [at(10)]);
		expect(view.headOf(1)).not.toBeNull();
		sync(view, run, [at(14)], [at(10)]);
		expect(view.headOf(1)).toBeNull();
	});

	it("puts a monster's head above its feet, as high as its picture", () => {
		const { run, view } = setup([at(10)]);
		run.mobs = [mob(1, at(10), "goblin")];
		view.sync(run, true);
		const head = view.headOf(1);
		const { x, z } = view.worldOf(at(10));
		expect(head?.x).toBeCloseTo(x);
		expect(head?.z).toBeCloseTo(z);
		expect(head?.y).toBeCloseTo(loadedArt.mobs.goblin.height);
	});

	it("has no head for a monster it does not know", () => {
		const { view } = setup([at(10)]);
		expect(view.headOf(99)).toBeNull();
	});

	it("takes away the picture of a monster that is gone", () => {
		const { run, view } = setup([at(10)]);
		run.mobs = [mob(1, at(10))];
		view.sync(run, true);
		expect(sprite(view, at(10))).toBeDefined();
		run.mobs = [];
		view.sync(run);
		expect(sprite(view, at(10))).toBeUndefined();
		expect(view.headOf(1)).toBeNull();
	});

	it("keeps a mimic that has not stirred looking like a chest, even from where the hero does not see it", () => {
		const { run, view } = setup([], [at(10)]);
		run.mobs = [mob(1, at(10), "mimic", false), mob(2, at(14), "mimic", false)];
		view.sync(run, true);
		const resting = sprite(view, at(10));
		expect(resting?.visible).toBe(true);
		expect(mapOf(resting)).toBe(loadedArt.sprites.chest.texture);
		// まだ見ていない所のミミックは、宝箱としても出ない。
		expect(sprite(view, at(14))?.visible).toBe(false);
	});

	it("changes a mimic's picture from a chest to a monster when it wakes", () => {
		const { run, view } = setup([at(10)]);
		const mimic = mob(1, at(10), "mimic", false);
		run.mobs = [mimic];
		view.sync(run, true);
		expect(mapOf(sprite(view, at(10)))).toBe(loadedArt.sprites.chest.texture);
		mimic.awake = true;
		view.sync(run, true);
		const awake = sprite(view, at(10));
		expect(awake?.visible).toBe(true);
		expect(mapOf(awake)).not.toBe(loadedArt.sprites.chest.texture);
		expect(view.headOf(1)?.y).toBeCloseTo(loadedArt.mobs.mimic.height);
	});

	it("glides a monster towards the tile it moved to, not jumping there", () => {
		const { run, view } = setup([at(10), at(11)]);
		const walker = mob(1, at(10));
		run.mobs = [walker];
		view.sync(run, true);
		const from = view.worldOf(at(10)).z;
		const to = view.worldOf(at(11)).z;
		walker.tz = 11;
		view.sync(run);
		view.update(0.02, 0, run, 0, 0);
		const middle = view.headOf(1)?.z ?? Number.NaN;
		expect(middle).toBeGreaterThan(from);
		expect(middle).toBeLessThan(to);
		view.update(5, 0, run, 0, 0);
		expect(view.headOf(1)?.z).toBeCloseTo(to);
	});
});

function posing(awake = false) {
	const { run, view } = setup([at(10)]);
	run.mobs = [mob(1, at(10), "slime", awake)];
	view.sync(run, true);
	return { run, view };
}

const frameOf = (view: DungeonView, tile: Pos) => mapOf(sprite(view, tile))?.offset.x;

describe("the poses of a monster", () => {
	it("stands in the first frame", () => {
		const { run, view } = posing();
		view.update(0.01, 0, run, 0, 0);
		expect(frameOf(view, at(10))).toBe(0);
	});

	it("shows the attacking frame for a moment and then goes back", () => {
		const { run, view } = posing();
		view.pose(1, "attack");
		view.update(0.1, 0, run, 0, 0);
		expect(frameOf(view, at(10))).toBe(0.5);
		view.update(0.3, 0, run, 0, 0);
		expect(frameOf(view, at(10))).toBe(0);
	});

	it("shows the hurt frame for a moment and then goes back", () => {
		const { run, view } = posing();
		view.pose(1, "hurt");
		view.update(0.1, 0, run, 0, 0);
		expect(frameOf(view, at(10))).toBe(0.75);
		view.update(0.3, 0, run, 0, 0);
		expect(frameOf(view, at(10))).toBe(0);
	});

	it("shifts an awake monster between standing and moving as time goes on", () => {
		const { run, view } = posing(true);
		const seen = new Set<number | undefined>();
		for (let second = 0; second < 2; second += 0.2) {
			view.update(0.01, second, run, 0, 0);
			seen.add(frameOf(view, at(10)));
		}
		expect(seen).toEqual(new Set([0, 0.25]));
	});

	it("ignores a pose for a monster it does not know", () => {
		const { run, view } = posing();
		view.pose(99, "attack");
		view.update(0.1, 0, run, 0, 0);
		expect(frameOf(view, at(10))).toBe(0);
	});

	it("keeps a single-picture boss in its one frame while it breathes", () => {
		const { run, view } = setup([at(10)]);
		run.mobs = [mob(1, at(10), "kingSlime")];
		view.sync(run, true);
		const boss = sprite(view, at(10));
		view.update(0.01, 0, run, 0, 0);
		const before = boss?.scale.y;
		view.update(0.01, 0.3, run, 0, 0);
		expect(boss?.scale.y).not.toBe(before);
		expect(MOBS.kingSlime.boss).toBe(true);
	});
});

describe("chests on a dungeon floor", () => {
	it("shows a chest once the hero has seen its tile, and not before", () => {
		const { run, view } = setup([at(10)], [at(12)]);
		run.chests = [
			{ ...at(10), opened: false },
			{ ...at(12), opened: false },
			{ ...at(14), opened: false },
		];
		view.sync(run, true);
		expect(sprite(view, at(10), 0.2)?.visible).toBe(true);
		expect(sprite(view, at(12), 0.2)?.visible).toBe(true);
		expect(sprite(view, at(14), 0.2)?.visible).toBe(false);
	});

	it("changes the picture when the chest is opened, and only then", () => {
		const { run, view } = setup([at(10)]);
		const chest = { ...at(10), opened: false };
		run.chests = [chest];
		view.sync(run, true);
		const shut = sprite(view, at(10), 0.2);
		expect(mapOf(shut)).toBe(loadedArt.sprites.chest.texture);
		view.sync(run, true);
		expect(sprite(view, at(10), 0.2)).toBe(shut);
		chest.opened = true;
		view.sync(run, true);
		const open = sprite(view, at(10), 0.2);
		expect(open).not.toBe(shut);
		expect(mapOf(open)).toBe(loadedArt.sprites.chestOpen.texture);
		expect(view.object.children).not.toContain(shut);
	});
});

const effects = (view: DungeonView) =>
	view.object.children.filter((child): child is Mesh => child instanceof Mesh && child.renderOrder === 10);

describe("effects", () => {
	it("are hidden until played", () => {
		const { view } = setup([]);
		expect(effects(view)).toHaveLength(2);
		for (const effect of effects(view)) expect(effect.visible).toBe(false);
	});

	it("play over a tile, step through their frames and go away", () => {
		const { run, view } = setup([at(10)]);
		view.play("slash", at(10));
		const shown = effects(view).filter((effect) => effect.visible);
		expect(shown).toHaveLength(1);
		const [effect] = shown;
		expect(effect?.position.x).toBeCloseTo(view.worldOf(at(10)).x);
		view.update(0.01, 0, run, 0, 0);
		expect(mapOf(effect)?.offset.x ?? Number.NaN).toBe(0);
		view.update(0.1, 0, run, 0, 0);
		expect(effect?.visible).toBe(true);
		expect(mapOf(effect)?.offset.x).toBeGreaterThan(0);
		view.update(1, 0, run, 0, 0);
		expect(effect?.visible).toBe(false);
	});

	it("last longer for healing than for a slash", () => {
		const { run, view } = setup([at(10)]);
		view.play("slash", at(10));
		view.play("heal", at(10));
		view.update(0.3, 0, run, 0, 0);
		const visible = effects(view).filter((effect) => effect.visible);
		expect(visible).toHaveLength(1);
	});
});

describe("the things a floor has besides monsters and chests", () => {
	it("shows the stairs down once the hero has seen them", () => {
		const { run, view } = setup([]);
		const stairs = () => view.object.children.find((child) => child instanceof Mesh && child.position.y === 0.02);
		view.sync(run, true);
		expect(stairs()?.visible).toBe(false);
		sync(view, run, [run.plan.stairs]);
		expect(stairs()?.visible).toBe(true);
		const { x, z } = view.worldOf(run.plan.stairs);
		expect(stairs()?.position.x).toBeCloseTo(x);
		expect(stairs()?.position.z).toBeCloseTo(z);
	});

	it("shows the gate home only once it has opened", () => {
		const { run, view } = setup([at(10)]);
		const gate = () =>
			view.object.children.find((child) =>
				child.children.some((part) => part instanceof PointLight && part.distance === 7),
			);
		expect(gate()?.visible).toBe(false);
		run.gate = at(10);
		view.sync(run, true);
		expect(gate()?.visible).toBe(true);
		expect(gate()?.position.x).toBeCloseTo(view.worldOf(at(10)).x);
	});

	it("lights the nearest torches only while their wall is in view", () => {
		const plan = { ...corridorPlan(), torches: [{ tx: tx - 1, tz: 10 }] };
		const run = emptyRun(plan);
		look(run, []);
		const view = new DungeonView(loadedArt);
		view.build(run);
		const torchLights = () =>
			view.object.children.filter((child) => child instanceof PointLight && child.distance === 9 && child.visible);
		const torch = () =>
			view.object.children
				.flatMap((child) => child.children)
				.find((child) => child instanceof Mesh && child.position.y === 1.25);
		expect(torchLights()).toHaveLength(0);
		expect(torch()?.visible).toBe(false);
		sync(view, run, [at(10)]);
		expect(torchLights()).toHaveLength(1);
		expect(torch()?.visible).toBe(true);
	});

	it("burns the hero's torch brighter and further than the dark", () => {
		const { run, view } = setup([at(10)]);
		const heroLight = () =>
			view.object.children.find(
				(child): child is PointLight =>
					child instanceof PointLight && child.distance >= 4 && child.distance !== 9 && child.distance !== 7,
			);
		view.update(0.1, 0, run, 1, 2);
		const lit = heroLight();
		const brightness = lit?.intensity ?? 0;
		expect(lit?.position.x).toBe(1);
		expect(lit?.distance).toBe(16);
		run.hero.light = 0;
		view.update(0.1, 0, run, 1, 2);
		expect(lit?.distance).toBe(4);
		expect(lit?.intensity).toBeLessThan(brightness);
	});
});
