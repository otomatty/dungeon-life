import { describe, expect, it } from "vite-plus/test";
import { ITEM_KINDS, ITEMS, MOBS, type ItemKind, type MobKind } from "../src/client/game/dungeon/content.ts";
import type { Pos } from "../src/client/game/dungeon/floor.ts";
import { Run, type Mob } from "../src/client/game/dungeon/run.ts";
import { forEachSeed } from "./seeds.ts";

/** The entrance room has space to move straight south from the start. */
function quietRun(seed = 5): Run {
	const run = new Run(seed);
	run.mobs = [];
	run.chests = [];
	return run;
}

function walkBackAndForth(run: Run, steps: number): void {
	for (let step = 0; step < steps; step++) expect(run.step(step % 2 === 0 ? "down" : "up")).toBe(true);
}

function monster(id: number, pos: Pos, kind: MobKind = "slime"): Mob {
	const { hp, attack } = MOBS[kind];
	return { id, ...pos, kind, hp, maxHp: hp, attack, awake: false, energy: 0 };
}

function state(run: Run) {
	const { floor, plan, turn, outcome, hero, mobs, chests, gate, events, seen, visible } = run;
	return { floor, plan, turn, outcome, hero, mobs, chests, gate, events, seen, visible };
}

describe("using expedition supplies", () => {
	it("heals forty percent of maximum health and caps healing at full health", () => {
		const run = quietRun();
		const { hero } = run;
		hero.bag.potion = 3;
		hero.hp = 10;
		const restored = Math.round(hero.maxHp * 0.4);
		expect(run.use("potion")).toBe(true);
		expect(hero.hp).toBe(10 + restored);
		expect(run.events).toContainEqual({ type: "heal", at: run.plan.start, amount: restored });

		hero.hp = hero.maxHp - 3;
		expect(run.use("potion")).toBe(true);
		expect(hero.hp).toBe(hero.maxHp);
		expect(run.events).toContainEqual({ type: "heal", at: run.plan.start, amount: 3 });

		expect(run.use("potion")).toBe(true);
		expect(hero.hp).toBe(hero.maxHp);
		expect(run.events).toEqual([]);
		expect(hero.bag.potion).toBe(0);
	});

	it("restores thirty-five food with bread and caps food at one hundred", () => {
		const run = quietRun();
		run.hero.food = 50;
		expect(run.use("bread")).toBe(true);
		expect(run.hero.food).toBe(85);
		expect(run.use("bread")).toBe(true);
		expect(run.hero.food).toBe(100);
		expect(run.hero.bag.bread).toBe(0);
	});

	it("lights a fresh torch and makes the room visible again", () => {
		const run = quietRun();
		run.hero.light = 0;
		run.wait();
		const { tx, tz } = run.hero;
		expect(run.sees(tx, tz + 2)).toBe(false);
		expect(run.use("torch")).toBe(true);
		expect(run.hero.light).toBe(100);
		expect(run.hero.bag.torch).toBe(0);
		expect(run.sees(tx, tz + 2)).toBe(true);
	});

	it("leaves the run unchanged when an item is missing", () => {
		const run = quietRun();
		for (const item of ITEM_KINDS) run.hero.bag[item] = 0;
		const before = structuredClone(state(run));
		for (const item of ITEM_KINDS) expect(run.use(item), item).toBe(false);
		expect(state(run)).toEqual(before);
	});

	it("consumes a recall scroll to escape with the hero's gold", () => {
		const run = quietRun();
		run.hero.bag.recall = 1;
		run.hero.gold = 30;
		expect(run.use("recall")).toBe(true);
		expect(run.outcome).toBe("escaped");
		expect(run.hero.bag.recall).toBe(0);
		expect(run.hero.gold).toBe(30);
		expect(run.events).toContainEqual({ type: "say", text: "帰還の巻物を読んだ。" });
	});

	it("keeps the stairs shut and the recall scroll unused while the boss is alive", () => {
		const run = new Run(9, 5);
		Object.assign(run.hero, run.plan.stairs);
		run.hero.bag.recall = 1;

		expect(run.spot).toBeNull();
		expect(run.interact()).toBe(false);
		expect(run.floor).toBe(5);
		expect(run.use("recall")).toBe(false);
		expect(run.hero.bag.recall).toBe(1);
		expect(run.events).toEqual([{ type: "say", text: "主の気配に阻まれて、巻物が働かない。" }]);
		expect(run.outcome).toBeNull();
		expect(run.turn).toBe(0);
	});
});

describe("hunger and torchlight", () => {
	it("warns when food reaches twenty and deals one damage per turn once food runs out", () => {
		const run = quietRun();
		const { hero } = run;
		hero.food = 21;
		walkBackAndForth(run, 11);
		expect(hero.food).toBe(21);
		expect(run.step("up")).toBe(true);
		expect(hero.food).toBe(20);
		expect(run.events).toContainEqual({ type: "say", text: "お腹がすいてきた。" });

		hero.food = 1;
		walkBackAndForth(run, 11);
		expect(hero.food).toBe(1);
		hero.hp = 3;
		expect(run.step("up")).toBe(true);
		expect(hero.food).toBe(0);
		expect(hero.hp).toBe(2);
		expect(run.events).toContainEqual({ type: "say", text: "空腹で目が回る……。" });
		expect(run.events).toContainEqual({ type: "damage", at: run.plan.start, amount: 1, onHero: true });

		run.wait();
		expect(hero.hp).toBe(1);
		expect(run.outcome).toBeNull();
		run.wait();
		expect(hero.hp).toBe(0);
		expect(run.outcome).toBe("dead");
		expect(run.events.at(-1)).toEqual({ type: "say", text: "空腹で力尽きた……。" });
	});

	it("burns through light while walking and replaces a spent torch with a spare", () => {
		const run = quietRun();
		run.hero.light = 1;
		walkBackAndForth(run, 7);
		expect(run.hero.light).toBe(1);
		expect(run.hero.bag.torch).toBe(1);
		expect(run.step("up")).toBe(true);
		expect(run.hero.light).toBe(100);
		expect(run.hero.bag.torch).toBe(0);
		expect(run.events).toContainEqual({ type: "say", text: "松明が燃えつきた。新しい松明に火をつけた。" });
	});

	it("narrows current sight without forgetting the room when no spare torch remains", () => {
		const run = quietRun();
		const { tx, tz } = run.hero;
		run.hero.light = 1;
		run.hero.bag.torch = 0;
		const litSight = run.sight;
		const litTiles = run.visible.filter(Boolean).length;
		expect(run.sees(tx, tz + 2)).toBe(true);

		walkBackAndForth(run, 8);

		expect(run.hero.light).toBe(0);
		expect(run.sight).toBeLessThan(litSight);
		expect(run.visible.filter(Boolean).length).toBeLessThan(litTiles);
		expect(run.sees(tx, tz + 1)).toBe(true);
		expect(run.sees(tx, tz + 2)).toBe(false);
		expect(run.seen[(tz + 2) * run.plan.width + tx]).toBe(true);
		expect(run.events).toContainEqual({ type: "say", text: "松明が燃えつきた。あたりが見えない。" });
	});

	it("advances time while waiting and heals one point on every eighth turn", () => {
		const run = quietRun();
		run.hero.hp = run.hero.maxHp - 2;
		for (let cycle = 0; cycle < 3; cycle++) {
			const hp = run.hero.hp;
			for (let turn = 0; turn < 7; turn++) run.wait();
			expect(run.hero.hp).toBe(hp);
			run.wait();
			expect(run.hero.hp).toBe(Math.min(hp + 1, run.hero.maxHp));
			expect(run.turn).toBe((cycle + 1) * 8);
		}
		expect(run.hero).toMatchObject({ ...run.plan.start, food: 100, light: 100 });
	});
});

describe("finished expeditions", () => {
	it.each(["dead", "escaped"])("ignores every action after the hero is %s", (outcome) => {
		const run = quietRun();
		if (outcome === "dead") {
			run.hero.food = 0;
			run.hero.hp = 1;
			run.wait();
		} else {
			run.interact();
		}
		expect(run.outcome).toBe(outcome);
		const before = structuredClone(state(run));
		expect(run.step("down")).toBe(false);
		const wait: () => unknown = run.wait.bind(run);
		expect(wait()).toBeUndefined();
		expect(run.use("potion")).toBe(false);
		expect(run.interact()).toBe(false);
		expect(state(run)).toEqual(before);
	});
});

describe("monster turns", () => {
	it("keeps a monster asleep when a wall blocks its line of sight", () => {
		const run = quietRun();
		const { tx, tz } = run.hero;
		const open = [...run.plan.open];
		open[(tz + 1) * run.plan.width + tx] = false;
		run.plan = { ...run.plan, open };
		const mob = monster(99, { tx, tz: tz + 2 });
		run.mobs = [mob];

		run.wait();

		expect(mob).toMatchObject({ tx, tz: tz + 2, awake: false });
		expect(run.events).toEqual([]);
	});

	it("keeps a distant monster asleep even across an unobstructed hall", () => {
		const run = new Run(9, 5);
		const { tx, tz } = run.hero;
		const mob = monster(99, { tx, tz: tz - 8 });
		run.mobs = [mob];

		run.wait();

		expect(mob).toMatchObject({ tx, tz: tz - 8, awake: false });
		expect(run.events).toEqual([]);
	});

	it("wakes and pursues a visible hero before striking from an adjacent tile", () => {
		const run = quietRun();
		const { tx, tz, hp } = run.hero;
		const mob = monster(99, { tx, tz: tz + 3 });
		run.mobs = [mob];

		run.wait();
		expect(mob).toMatchObject({ tx, tz: tz + 2, awake: true });
		run.wait();
		expect(mob).toMatchObject({ tx, tz: tz + 1 });
		expect(run.hero.hp).toBe(hp);
		run.wait();
		expect(run.events).toContainEqual({ type: "strike", by: mob.id, towards: { tx, tz } });
		expect(run.hero.hp).toBeLessThan(hp);
	});

	it("tries the other axis when a chest or another monster blocks the longer path", () => {
		const run = new Run(9, 5);
		const { tx, tz } = run.hero;
		const mob = monster(99, { tx: tx - 3, tz: tz - 2 });
		const blocker = monster(100, { tx: tx - 1, tz: tz - 1 }, "mimic");
		run.mobs = [mob, blocker];
		run.chests = [{ tx: tx - 2, tz: tz - 2, opened: false }];

		run.wait();
		expect(mob).toMatchObject({ tx: tx - 3, tz: tz - 1 });
		run.wait();
		expect(mob).toMatchObject({ tx: tx - 2, tz: tz - 1 });
		run.wait();
		expect(mob).toMatchObject({ tx: tx - 2, tz });
		expect(blocker).toMatchObject({ tx: tx - 1, tz: tz - 1, awake: false });
	});

	it("lets a boss call an awake minion into a free tile, up to six monsters", () => {
		const run = new Run(9, 5);
		const { tx, tz } = run.hero;
		const boss = monster(99, { tx, tz: tz - 4 }, "kingSlime");
		const guards = Array.from({ length: 4 }, (_, index) => monster(100 + index, { tx: tx - 5 + index, tz }, "mimic"));
		run.mobs = [boss, ...guards];
		run.chests = [
			{ tx, tz: tz - 5, opened: true },
			{ tx, tz: tz - 3, opened: false },
		];
		for (let turn = 0; turn < 5; turn++) run.wait();
		expect(run.mobs).toHaveLength(5);
		expect(boss).toMatchObject({ tx, tz: tz - 4 });

		run.wait();
		expect(run.mobs).toHaveLength(6);
		expect(run.mobAt(tx - 1, tz - 4)).toMatchObject({ kind: "slime", awake: true });
		expect(run.events).toContainEqual({ type: "say", text: "スライムキングが仲間を呼んだ！" });

		for (let turn = 0; turn < 6; turn++) run.wait();
		expect(run.mobs).toHaveLength(6);
		expect(run.events).not.toContainEqual({ type: "say", text: "スライムキングが仲間を呼んだ！" });
		expect(run.outcome).toBeNull();
	});

	it("cannot summon a minion into an occupied tile", () => {
		const run = new Run(9, 5);
		const { tx, tz } = run.hero;
		const boss = monster(99, { tx, tz: tz - 4 }, "kingSlime");
		run.mobs = [boss];
		run.chests = [
			{ tx, tz: tz - 5, opened: false },
			{ tx, tz: tz - 3, opened: false },
			{ tx: tx - 1, tz: tz - 4, opened: false },
			{ tx: tx + 1, tz: tz - 4, opened: false },
		];
		for (let turn = 0; turn < 6; turn++) run.wait();
		expect(run.mobs).toEqual([boss]);
		expect(boss).toMatchObject({ tx, tz: tz - 4, awake: true });
		expect(run.events).toEqual([]);
	});

	it("stops other monsters from acting on the turn the hero is killed", () => {
		const run = quietRun();
		const { tx, tz } = run.hero;
		expect(run.step("down")).toBe(true);
		const attacker = monster(99, { tx, tz: tz + 2 });
		const follower = monster(100, { tx, tz: tz + 3 });
		run.mobs = [attacker, follower];
		run.hero.hp = 1;

		run.wait();

		expect(run.outcome).toBe("dead");
		expect(run.events.at(-1)).toEqual({ type: "say", text: "スライムに倒された……。" });
		expect(follower).toMatchObject({ tx, tz: tz + 3, awake: false, energy: 0 });
	});
});

describe("seeded expedition turns", () => {
	it("announces critical hits and gives them more power than ordinary strikes", () => {
		const damage = { critical: new Set<number>(), ordinary: new Set<number>() };
		forEachSeed(32, (seed) => {
			const run = quietRun(seed);
			const { tx, tz } = run.hero;
			const mob = monster(99, { tx, tz: tz + 1 }, "golem");
			run.mobs = [mob];
			expect(run.step("down")).toBe(true);
			const critical = run.events.some((event) => event.type === "say" && event.text === "会心の一撃！");
			damage[critical ? "critical" : "ordinary"].add(mob.maxHp - mob.hp);
		});
		expect(damage.critical.size).toBeGreaterThan(0);
		expect(damage.ordinary.size).toBeGreaterThan(0);
		expect(Math.min(...damage.critical)).toBeGreaterThan(Math.max(...damage.ordinary));
	});

	it("sometimes lets a bat veer away from the direct path to the hero", () => {
		let detours = 0;
		let directMoves = 0;
		forEachSeed(32, (seed) => {
			const run = new Run(seed, 5);
			const { tx, tz } = run.hero;
			const bat = monster(99, { tx, tz: tz - 3 }, "bat");
			run.mobs = [bat];
			run.wait();
			expect(bat.awake).toBe(true);
			expect(Math.abs(bat.tx - tx) + Math.abs(bat.tz - (tz - 3))).toBe(1);
			if (bat.tx === tx && bat.tz === tz - 2) directMoves++;
			else detours++;
		});
		expect(detours).toBeGreaterThan(0);
		expect(directMoves).toBeGreaterThan(0);
	});

	it("finds gold and exactly one item in each chest, with different loot across seeds", () => {
		const foundKinds = new Set<ItemKind>();
		forEachSeed(64, (seed) => {
			const run = quietRun(seed);
			const { tx, tz } = run.hero;
			const chest = { tx, tz: tz + 1, opened: false };
			run.chests = [chest];
			const bag = { ...run.hero.bag };
			expect(run.step("down")).toBe(true);
			expect(chest.opened).toBe(true);
			const found = ITEM_KINDS.filter((kind) => run.hero.bag[kind] !== bag[kind]);
			expect(found).toHaveLength(1);
			for (const kind of found) {
				foundKinds.add(kind);
				expect(run.hero.bag[kind]).toBe(bag[kind] + 1);
				expect(run.hero.gold).toBeGreaterThan(0);
				expect(run.events).toContainEqual({
					type: "say",
					text: `宝箱を開けた。${run.hero.gold}Gと${ITEMS[kind].name}を手に入れた。`,
				});
			}
			const contents = { bag: { ...run.hero.bag }, gold: run.hero.gold };
			expect(run.step("down")).toBe(false);
			expect(run.hero).toMatchObject(contents);
		});
		expect(foundKinds).toEqual(new Set(ITEM_KINDS));
	});

	it("replays the same events, hero and monsters from the same seed and actions", () => {
		forEachSeed(8, (seed) => {
			const prepare = () => {
				const run = new Run(seed, 5);
				const { tx, tz } = run.hero;
				run.mobs = [{ ...monster(99, { tx, tz: tz - 1 }, "bat"), hp: 30, maxHp: 30 }];
				run.chests = [{ tx: tx + 1, tz, opened: false }];
				return run;
			};
			const first = prepare();
			const second = prepare();
			const actions = [
				(run: Run) => run.step("up"),
				(run: Run) => run.step("right"),
				(run: Run) => {
					run.wait();
					return null;
				},
				(run: Run) => run.use("bread"),
				(run: Run) => run.step("up"),
				(run: Run) => run.use("potion"),
			];
			for (const action of actions) {
				expect(action(first)).toBe(action(second));
				expect(state(first)).toEqual(state(second));
			}
			expect(first.turn).toBeGreaterThan(0);
			expect(first.chests).toMatchObject([{ opened: true }]);
		});
	});
});
