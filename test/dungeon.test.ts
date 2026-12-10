import { describe, expect, it } from "vite-plus/test";
import { AutoPlay, autoModeFor, enemiesInView, nextAutoStep, type AutoMode } from "../src/client/game/dungeon/auto.ts";
import { DUNGEON, MOBS } from "../src/client/game/dungeon/content.ts";
import { generateFloor, isOpen, type FloorPlan } from "../src/client/game/dungeon/floor.ts";
import { visibleTiles } from "../src/client/game/dungeon/sight.ts";
import { Run } from "../src/client/game/dungeon/run.ts";
import { forEachSeed } from "./seeds.ts";

/** A run with the monsters removed, for testing the hero's own rules. */
function quietRun(seed = 5): Run {
	const run = new Run(seed);
	run.mobs = [];
	return run;
}

/** Walks a run down to a floor and leaves only that floor's boss, one blow from death. */
function bossFight(floor: number) {
	const run = new Run(9);
	while (run.floor < floor) {
		run.mobs = [];
		run.gate = { tx: 0, tz: 0 };
		run.hero.tx = run.plan.stairs.tx;
		run.hero.tz = run.plan.stairs.tz;
		run.interact();
	}
	const king = run.mobs.find((mob) => MOBS[mob.kind].boss);
	if (king === undefined) throw new Error("No boss on this floor");
	expect(run.use("recall")).toBe(false);
	expect(run.stairsOpen).toBe(false);
	run.mobs = [king];
	king.hp = 1;
	run.hero.tx = king.tx;
	run.hero.tz = king.tz + 1;
	run.step("up");
	return run;
}

/** Keeps taking the step that is proposed until none is left, and says how many turns that took. */
function runAuto(run: Run, mode: AutoMode, limit = 3000): number {
	for (let turns = 0; turns < limit; turns++) {
		const facing = nextAutoStep(run, mode);
		if (facing === null) return turns;
		expect(run.step(facing)).toBe(true);
	}
	throw new Error("Never came to rest");
}

const count = (visible: boolean[]) => visible.filter(Boolean).length;

describe("an expedition", () => {
	it("starts the hero at the entrance, which is also the way out", () => {
		const run = new Run(11);
		expect(run.hero).toMatchObject({ tx: run.plan.start.tx, tz: run.plan.start.tz, hp: 72, level: 1 });
		expect(run.spot).toBe("exit");
		expect(run.interact()).toBe(true);
		expect(run.outcome).toBe("escaped");
	});

	it("does not walk through walls", () => {
		const run = quietRun();
		let moved = 0;
		for (let i = 0; i < 60; i++) moved += run.step("up") ? 1 : 0;
		expect(moved).toBeLessThan(60);
		expect(isOpen(run.plan, run.hero.tx, run.hero.tz)).toBe(true);
	});

	it("makes the hero hungry and burns the torch as they walk", () => {
		const run = quietRun();
		run.hero.bag.torch = 0;
		for (let i = 0; i < 240; i++)
			if (!run.step(i % 2 === 0 ? "left" : "right")) run.step(i % 2 === 0 ? "right" : "left");
		expect(run.hero.food).toBeLessThan(100);
		expect(run.hero.light).toBeLessThan(run.hero.food);
	});

	it("fights a monster that stands in the way, and gains experience for the kill", () => {
		const run = quietRun();
		const { hero } = run;
		run.mobs = [
			{ id: 99, kind: "slime", tx: hero.tx, tz: hero.tz + 1, hp: 5, maxHp: 5, attack: 4, awake: true, energy: 0 },
		];
		expect(isOpen(run.plan, hero.tx, hero.tz + 1)).toBe(true);
		for (let i = 0; i < 5 && run.mobs.length > 0; i++) run.step("down");
		expect(run.mobs).toHaveLength(0);
		expect(hero.xp + hero.level).toBeGreaterThan(1);
		expect(hero.tz).toBe(run.plan.start.tz);
	});

	it("lets monsters hurt and finally kill the hero", () => {
		const run = quietRun();
		const { hero } = run;
		const spot = [
			{ tx: hero.tx + 1, tz: hero.tz },
			{ tx: hero.tx - 1, tz: hero.tz },
			{ tx: hero.tx, tz: hero.tz + 1 },
			{ tx: hero.tx, tz: hero.tz - 1 },
		].find((pos) => isOpen(run.plan, pos.tx, pos.tz));
		expect(spot).toBeDefined();
		if (spot === undefined) return;
		run.mobs = [{ id: 99, kind: "golem", ...spot, hp: 9999, maxHp: 9999, attack: 60, awake: true, energy: 0 }];
		for (let i = 0; i < 20 && run.outcome === null; i++) run.wait();
		expect(run.outcome).toBe("dead");
		expect(hero.hp).toBe(0);
	});

	it("uses items from the bag", () => {
		const run = quietRun();
		run.hero.hp = 10;
		expect(run.use("potion")).toBe(true);
		expect(run.hero.hp).toBe(10 + Math.round(72 * 0.4));
		run.hero.food = 50;
		run.use("bread");
		expect(run.hero.food).toBe(85);
		expect(run.hero.bag).toMatchObject({ potion: 1, bread: 1 });
		expect(run.use("recall")).toBe(false);
	});

	it("goes down the stairs to a new floor", () => {
		const run = quietRun();
		run.hero.tx = run.plan.stairs.tx;
		run.hero.tz = run.plan.stairs.tz;
		expect(run.spot).toBe("stairs");
		expect(run.interact()).toBe(true);
		expect(run.floor).toBe(2);
		expect(run.hero).toMatchObject(run.plan.start);
		expect(run.events).toContainEqual({ type: "floor" });
	});

	it("opens a gate home and the stairs down when the first boss falls", () => {
		const run = bossFight(5);
		expect(run.gate).toEqual({ tx: run.plan.stairs.tx + 2, tz: run.plan.stairs.tz });
		expect(isOpen(run.plan, run.plan.stairs.tx + 2, run.plan.stairs.tz)).toBe(true);
		expect(run.stairsOpen).toBe(true);
		run.hero.tx = run.plan.stairs.tx + 2;
		run.hero.tz = run.plan.stairs.tz;
		expect(run.spot).toBe("gate");
		run.interact();
		// Going home from half way is a retreat, not a conquest.
		expect(run.outcome).toBe("escaped");
	});

	it("goes on below the first boss", () => {
		const run = bossFight(5);
		run.hero.tx = run.plan.stairs.tx;
		run.hero.tz = run.plan.stairs.tz;
		expect(run.spot).toBe("stairs");
		run.interact();
		expect(run.floor).toBe(6);
		expect(run.outcome).toBeNull();
	});

	it("is conquered through the gate behind the last boss", () => {
		const run = bossFight(DUNGEON.floors);
		expect(run.gate).toEqual(run.plan.stairs);
		expect(run.stairsOpen).toBe(false);
		run.hero.tx = run.plan.stairs.tx;
		run.hero.tz = run.plan.stairs.tz;
		expect(run.spot).toBe("gate");
		run.interact();
		expect(run.outcome).toBe("cleared");
		expect(run.hero.gold).toBeGreaterThan(0);
	});

	it("remembers what the hero has seen, for the map", () => {
		const run = quietRun();
		const { plan, hero } = run;
		const seen = (tx: number, tz: number) => run.seen[tz * plan.width + tx] === true;
		expect(seen(hero.tx, hero.tz)).toBe(true);
		const room = plan.rooms.find(
			(r) => hero.tx >= r.tx && hero.tx < r.tx + r.width && hero.tz >= r.tz && hero.tz < r.tz + r.depth,
		);
		expect(room).toBeDefined();
		if (room === undefined) return;
		// The whole start room is known at once; the far side of the floor is not.
		expect(seen(room.tx, room.tz + room.depth - 1)).toBe(true);
		expect(seen(room.tx + room.width - 1, room.tz)).toBe(true);
		expect(run.seen.filter(Boolean).length).toBeLessThan(plan.width * plan.depth * 0.4);
		run.hero.tx = run.plan.stairs.tx;
		run.hero.tz = run.plan.stairs.tz;
		run.interact();
		// A new floor starts unknown again.
		expect(run.floor).toBe(2);
		expect(run.seen.filter(Boolean).length).toBeLessThan(plan.width * plan.depth * 0.4);
	});

	it("hides a mimic as a chest until it is touched", () => {
		const run = quietRun();
		const { hero } = run;
		expect(isOpen(run.plan, hero.tx, hero.tz + 1)).toBe(true);
		const hp = MOBS.mimic.hp;
		run.mobs = [
			{ id: 7, kind: "mimic", tx: hero.tx, tz: hero.tz + 1, hp, maxHp: hp, attack: 9, awake: false, energy: 0 },
		];
		run.wait();
		expect(hero.hp).toBe(72);
		run.step("down");
		expect(run.mobs[0]?.awake).toBe(true);
		run.wait();
		expect(hero.hp).toBeLessThan(72);
	});
});

describe("playing by itself", () => {
	it("stops exploring a known boss floor while the stairs are sealed", () => {
		const run = new Run(9, 5);
		run.seen.fill(true);
		expect(run.stairsOpen).toBe(false);
		expect(run.gate).toBeNull();
		expect(nextAutoStep(run, "explore")).toBeNull();
	});

	it("explores when nothing is in view and fights when something is", () => {
		const run = new Run(5);
		run.mobs = [];
		expect(autoModeFor(run)).toBe("explore");
		const { hero } = run;
		run.mobs = [
			{ id: 99, kind: "slime", tx: hero.tx, tz: hero.tz + 2, hp: 5, maxHp: 5, attack: 1, awake: true, energy: 0 },
		];
		expect(enemiesInView(run)).toHaveLength(1);
		expect(autoModeFor(run)).toBe("attack");
	});

	it("explores the whole floor, opens every chest and stops on the stairs", () => {
		forEachSeed([5, 9, 117], (seed) => {
			const run = new Run(seed);
			run.mobs = [];
			runAuto(run, "explore");
			const { plan, hero } = run;
			const unseen = plan.open.filter((open, index) => open && run.seen[index] !== true);
			expect(unseen).toHaveLength(0);
			expect(run.chests.every((chest) => chest.opened)).toBe(true);
			expect({ tx: hero.tx, tz: hero.tz }).toEqual(plan.stairs);
			expect(run.outcome).toBeNull();
		});
	});

	it("walks up to a monster in view and fights until it falls", () => {
		const run = new Run(5);
		const { hero } = run;
		// The start is in the top row of its room, so there is floor straight below.
		run.mobs = [
			{ id: 99, kind: "slime", tx: hero.tx, tz: hero.tz + 3, hp: 30, maxHp: 30, attack: 0, awake: false, energy: -1e9 },
		];
		expect(nextAutoStep(run, "attack")).toBe("down");
		runAuto(run, "attack");
		expect(run.mobs).toHaveLength(0);
		expect(hero.xp + hero.level).toBeGreaterThan(1);
	});

	it("does not treat a sleeping mimic as an enemy, but opens it like a chest", () => {
		const run = new Run(5);
		const { hero } = run;
		run.chests = [];
		run.mobs = [
			{ id: 99, kind: "mimic", tx: hero.tx, tz: hero.tz + 2, hp: 30, maxHp: 30, attack: 0, awake: false, energy: 0 },
		];
		expect(autoModeFor(run)).toBe("explore");
		expect(nextAutoStep(run, "explore")).toBe("down");
		run.step("down");
		run.step("down");
		// Touching it wakes it: now there is something to fight.
		expect(autoModeFor(run)).toBe("attack");
	});
});

describe("stopping automatic play", () => {
	it("stops exploring before taking another turn when an enemy comes into view", () => {
		const run = quietRun();
		const auto = new AutoPlay();
		auto.updateControls(autoModeFor(run), true, false);
		const { hero } = run;
		run.mobs = [
			{ id: 99, kind: "slime", tx: hero.tx, tz: hero.tz + 1, hp: 5, maxHp: 5, attack: 1, awake: true, energy: 0 },
		];
		expect(auto.takeTurn(run, autoModeFor(run))).toEqual({ acted: false, reason: "enemy" });
		expect(auto.mode).toBeNull();
		expect(run.turn).toBe(0);
	});

	it("finishes the last attack then comes to a silent stop before the next turn", () => {
		const run = quietRun();
		const auto = new AutoPlay();
		const { hero } = run;
		run.mobs = [
			{ id: 99, kind: "slime", tx: hero.tx, tz: hero.tz + 1, hp: 1, maxHp: 1, attack: 1, awake: true, energy: 0 },
		];
		const offered = autoModeFor(run);
		auto.updateControls(offered, true, false);
		expect(auto.takeTurn(run, offered)).toEqual({ acted: true, reason: null });
		expect(run.mobs).toHaveLength(0);
		expect(auto.mode).toBe("attack");
		expect(auto.takeTurn(run, autoModeFor(run))).toEqual({ acted: false, reason: "noEnemies" });
		expect(auto.mode).toBeNull();
	});

	it("reports finished exploration after getting to the stairs", () => {
		const run = quietRun();
		run.seen.fill(true);
		run.chests = [];
		Object.assign(run.hero, run.plan.stairs);
		const auto = new AutoPlay();
		auto.updateControls("explore", true, false);
		expect(auto.takeTurn(run, "explore")).toEqual({ acted: false, reason: "explored" });
		expect(auto.mode).toBeNull();
	});

	it("stops silently when an enemy is seen but cannot be reached", () => {
		const run = quietRun();
		const auto = new AutoPlay();
		const { hero, plan } = run;
		run.mobs = [
			{ id: 99, kind: "slime", tx: hero.tx, tz: hero.tz + 2, hp: 5, maxHp: 5, attack: 1, awake: true, energy: 0 },
		];
		// Leave sight intact while cutting off all paths out of the current tile.
		run.plan = { ...plan, open: plan.open.map((_, index) => index === hero.tz * plan.width + hero.tx) };
		const offered = autoModeFor(run);
		expect(offered).toBe("attack");
		auto.updateControls(offered, true, false);
		expect(auto.takeTurn(run, offered)).toEqual({ acted: false, reason: "unreachable" });
		expect(auto.mode).toBeNull();
	});

	it("stops if the proposed step fails to take a turn", () => {
		const run = quietRun();
		const auto = new AutoPlay();
		run.outcome = "escaped";
		expect(nextAutoStep(run, "explore")).not.toBeNull();
		auto.updateControls("explore", true, false);
		expect(auto.takeTurn(run, "explore")).toEqual({ acted: false, reason: "blocked" });
		expect(auto.mode).toBeNull();
	});

	it("only stops at the crossing below 30 percent HP", () => {
		const auto = new AutoPlay();
		expect(auto.checkHealth(30, 29, 100)).toBeNull();
		auto.updateControls("attack", true, false);
		expect(auto.checkHealth(29, 28, 100)).toBeNull();
		expect(auto.checkHealth(31, 30, 100)).toBeNull();
		expect(auto.mode).toBe("attack");
		expect(auto.checkHealth(30, 29, 100)).toBe("lowHp");
		expect(auto.mode).toBeNull();
	});

	it("hands control back to the player on manual input or on a new floor", () => {
		const auto = new AutoPlay();
		auto.updateControls("explore", true, true);
		expect(auto.mode).toBeNull();
		auto.updateControls("explore", true, false);
		auto.updateControls("explore", false, true);
		expect(auto.mode).toBeNull();

		auto.updateControls("explore", true, false);
		auto.enterFloor();
		expect(auto.mode).toBeNull();
		const run = quietRun();
		expect(auto.takeTurn(run, "explore")).toEqual({ acted: false, reason: null });
	});

	it("toggles off with the large button even if the offered mode has changed", () => {
		const auto = new AutoPlay();
		auto.updateControls("explore", true, false);
		auto.updateControls("attack", false, false);
		expect(auto.mode).toBe("explore");
		auto.updateControls("attack", true, false);
		expect(auto.mode).toBeNull();
	});
});

describe("sight", () => {
	const plan = generateFloor(117, 1);
	const inRoom = (room: FloorPlan["rooms"][number], index: number) => {
		const tx = index % plan.width;
		const tz = Math.floor(index / plan.width);
		return tx >= room.tx && tx < room.tx + room.width && tz >= room.tz && tz < room.tz + room.depth;
	};
	const room = plan.rooms.find(
		(r) =>
			plan.start.tx >= r.tx &&
			plan.start.tx < r.tx + r.width &&
			plan.start.tz >= r.tz &&
			plan.start.tz < r.tz + r.depth,
	);
	/** A corridor tile with no room next to it. */
	const corridor = (() => {
		for (let tz = 0; tz < plan.depth; tz++) {
			for (let tx = 0; tx < plan.width; tx++) {
				const near = plan.rooms.some(
					(r) => tx >= r.tx - 2 && tx < r.tx + r.width + 2 && tz >= r.tz - 2 && tz < r.tz + r.depth + 2,
				);
				if (isOpen(plan, tx, tz) && !near) return { tx, tz };
			}
		}
		throw new Error("No corridor far from every room on this floor");
	})();

	it("shows the whole room the hero stands in, and no other room", () => {
		if (room === undefined) throw new Error("The start is not in a room");
		const visible = visibleTiles(plan, plan.start, true);
		for (let index = 0; index < visible.length; index++) {
			const inStartRoom = inRoom(room, index);
			const inOtherRoom = plan.rooms.some((other) => other !== room && inRoom(other, index));
			if (!inStartRoom && !inOtherRoom) continue;
			expect(visible[index], `マス ${index} の視界`).toBe(inStartRoom);
			expect(inStartRoom && inOtherRoom, `マス ${index} で部屋が重なっている`).toBe(false);
		}
	});

	it("shows only the next tiles in a corridor", () => {
		const visible = visibleTiles(plan, corridor, true);
		expect(visible[corridor.tz * plan.width + corridor.tx]).toBe(true);
		expect(count(visible)).toBeLessThanOrEqual(5);
		visible.forEach((seen, index) => {
			if (!seen) return;
			const distance =
				Math.abs((index % plan.width) - corridor.tx) + Math.abs(Math.floor(index / plan.width) - corridor.tz);
			expect(distance).toBeLessThanOrEqual(1);
		});
	});

	it("sees no further than the next tile without a torch", () => {
		expect(count(visibleTiles(plan, plan.start, false))).toBeLessThanOrEqual(5);
	});

	it("is what a run remembers and what its monsters are judged by", () => {
		const run = new Run(117);
		run.mobs = [];
		expect(run.sees(run.hero.tx, run.hero.tz)).toBe(true);
		expect(run.visible.every((seen, index) => !seen || run.seen[index] === true)).toBe(true);
		// The start room is seen at once, and everything that is seen is remembered.
		const inRoomCount = count(run.visible);
		const remembered = count(run.seen);
		expect(inRoomCount).toBeGreaterThan(9);
		expect(remembered).toBeGreaterThanOrEqual(inRoomCount);
	});
});
