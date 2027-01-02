import { describe, expect, it } from "vite-plus/test";
import { CARRY } from "../src/client/game/cards.ts";
import { Farm } from "../src/client/game/farm.ts";
import { COMPOST, plantValley, tileCenter, YARD, type TilePos } from "../src/client/game/map.ts";
import { createRandom, pick, randomInt } from "../src/client/game/random.ts";
import { parseSaveData, type SaveData } from "../src/shared/save.ts";
import type { Question, Step } from "../src/shared/plan.ts";
import { newGame } from "../src/client/game/newGame.ts";
import { Wanderer } from "../src/client/game/wander.ts";
import { ripeTiles } from "../src/client/game/worker.ts";
import { REACH } from "../src/client/game/signs.ts";
import { forEachSeed } from "./seeds.ts";
import { VALLEY } from "./valley.ts";
import { ASIDE, entrustMowing, FIELD, pass, startVillage as startAnyVillage, YOUNG_MAN, type Scene } from "./work.ts";

/** 札の働き方を確かめるので、肥やしの山も使える村で始める。 */
const startVillage = (village?: Partial<SaveData["village"]>, farm?: Farm) => startAnyVillage(village, farm, true);

/** 村の様子をセーブに書いて、読み直す。 */
function reload({ farm, village }: Scene): Scene {
	const game = newGame(1);
	const written = { ...game, village: { ...game.village, ...village.draw() } };
	const read = parseSaveData(JSON.parse(JSON.stringify(written)));
	if (read === null) throw new Error("書いたセーブを読めません。");
	return startVillage(read.village, farm);
}

/** 札を直に渡した村。`marks` は途中から始めるとき。 */
function withPlan(steps: readonly Step[], more: Partial<SaveData["village"]["residents"][number]> = {}, step = 0) {
	const { x, z } = tileCenter(48, 23);
	return {
		plans: [{ id: "p1", steps }],
		residents: [
			{
				id: YOUNG_MAN,
				x,
				z,
				facing: "down" as const,
				home: null,
				skills: {},
				items: {},
				task: { plan: "p1", marks: [{ step, round: 0, otherwise: false }], done: 0 },
				...more,
			},
		],
	};
}
const PUT: Step = { do: "put", item: "grass", count: null, at: { building: YARD.id } };
const TAKE_FIVE: Step = { do: "take", item: "grass", count: 5, at: { building: YARD.id } };
const REAP: Step = { do: "reap", item: "grass", count: null, at: { tx: 46, tz: 23, width: 5, depth: 5 } };
const FULL: Question = { is: "full", building: YARD.id };
const TO_COMPOST: Step = { ...PUT, at: { building: COMPOST.id } };
/** 刈って置き場に置き、10 たまったら肥やしの山へ運ぶのを、ずっとくり返す。 */
const ROUND: Step = {
	do: "repeat",
	times: null,
	steps: [
		REAP,
		PUT,
		{
			do: "if",
			when: { is: "atLeast", building: YARD.id, item: "grass", count: 10 },
			steps: [{ ...TAKE_FIVE, count: 10 }, TO_COMPOST],
			otherwise: [],
		},
	],
};
const yard = (grass: number) => ({
	buildings: [{ id: YARD.id, kind: "yard", place: null, level: 1, work: 0, items: { grass } }],
});

/** 札の範囲(`REAP`)を、先にぜんぶ刈っておく。 */
function clearField(farm: Farm) {
	for (let tz = 23; tz < 28; tz++) for (let tx = 46; tx < 51; tx++) while (farm.work(tx, tz) !== null);
}

describe("someone who has been given a job", () => {
	it("cuts as much as they can carry, heaps it up at the yard and is done for the day", () => {
		const scene = startVillage();
		const { farm, village, worker } = scene;
		expect(worker.condition).toBe("strolling");
		expect(worker.letsPass).toBe(false);
		entrustMowing(scene);
		expect(worker.condition).toBe("working");
		// 狭い所で道をふさがないよう、主人公は働いている人を通り抜けられる。
		expect(worker.letsPass).toBe(true);
		const cut: TilePos[] = [];
		pass(scene, 300, () => {
			if (worker.justCut !== null) cut.push(worker.justCut);
			return worker.condition !== "working";
		});
		expect(worker.condition).toBe("done");
		expect(village.stores.stock(YARD.id, "grass")).toBe(CARRY);
		expect(worker.items).toEqual({ grass: 0 });
		expect(cut).toHaveLength(CARRY);
		for (const { tx, tz } of cut) {
			expect(farm.tiles[tz]?.[tx]?.ground).toBe("cleared");
			expect(Math.max(Math.abs(tx - FIELD.tx), Math.abs(tz - FIELD.tz))).toBeLessThanOrEqual(2);
		}
	});

	it("waits for the next morning once they are done, and begins again then", () => {
		const scene = startVillage();
		const { village, worker } = scene;
		entrustMowing(scene);
		pass(scene, 300, () => worker.condition === "done");
		const spot = { x: worker.x, z: worker.z };
		pass(scene, 20);
		expect(worker.condition).toBe("done");
		expect({ x: worker.x, z: worker.z }).toEqual(spot);
		village.dawn();
		expect(worker.condition).toBe("working");
		expect(worker.current?.do).toBe("reap");
	});

	it("stops in front of a full yard with what is left in their hands, and goes on once there is room", () => {
		const scene = startVillage(yard(8));
		const { village, worker } = scene;
		entrustMowing(scene);
		pass(scene, 300, () => worker.stop !== null);
		expect(worker.stop).toEqual({ why: "full", building: YARD.id });
		expect(village.stopped).toEqual([worker]);
		expect(worker.items["grass"]).toBe(6);
		expect(village.stores.fill(YARD.id)).toEqual({ total: 12, room: 12 });
		pass(scene, 10, () => worker.condition !== "stopped");
		expect(worker.condition, "goes on waiting").toBe("stopped");
		// 主人公が 4 つ取り出すと、その分だけ置いて、また止まる。
		const hands: Record<string, number> = {};
		village.stores.take(YARD.id, "grass", 4, hands);
		pass(scene, 3, () => worker.items["grass"] === 2);
		expect(worker.items["grass"]).toBe(2);
		pass(scene, 3, () => worker.stop !== null);
		expect(worker.condition).toBe("stopped");
		village.stores.take(YARD.id, "grass", 12, hands);
		pass(scene, 3, () => worker.condition === "done");
		expect(worker.condition).toBe("done");
		expect(village.stopped).toEqual([]);
		expect(hands["grass"]).toBe(16);
	});

	it("does not move a hand while a new day begins in the middle of their work", () => {
		const scene = startVillage(yard(12));
		const { village, worker } = scene;
		entrustMowing(scene);
		pass(scene, 300, () => worker.stop !== null);
		village.dawn();
		expect(worker.condition).toBe("stopped");
		expect(worker.current?.do).toBe("put");
	});

	it("finds nothing to do once everything around is cut, and says so", () => {
		const farm = new Farm(plantValley(5));
		clearField(farm);
		const scene = startVillage({}, farm);
		entrustMowing(scene);
		pass(scene, 5, () => scene.worker.condition !== "working");
		expect(scene.worker.condition).toBe("idle");
		expect(scene.worker.current).toBeNull();
		// 手が空いている人も、画面の端の人数に入る。
		expect(scene.village.stopped).toEqual([scene.worker]);
	});

	it("stops when there is no way to any of the work, and goes on once it is opened", () => {
		// 荒れ地の奥の 1 マスだけを任された。まわりは草に閉ざされている。
		const deep = { tx: 60, tz: 28, width: 1, depth: 1 };
		const scene = startVillage(withPlan([{ ...REAP, at: deep }]));
		const { farm, worker } = scene;
		pass(scene, 5, () => worker.stop !== null);
		expect(worker.stop).toEqual({ why: "cutOff" });
		for (let tz = 25; tz < 28; tz++) while (farm.work(60, tz) !== null);
		pass(scene, 60, () => worker.condition === "done");
		expect(worker.condition).toBe("done");
		expect(farm.jobAt(60, 28)).not.toBe("cut");
		expect(worker.items["grass"]).toBe(1);
	});

	it("no longer calls for help once there is nothing left to get at", () => {
		const deep = { tx: 60, tz: 28, width: 1, depth: 1 };
		const scene = startVillage(withPlan([{ ...REAP, at: deep }]));
		const { farm, village, worker } = scene;
		pass(scene, 5, () => worker.stop !== null);
		expect(village.stopped).toEqual([worker]);
		// 着けなかった 1 マスを、主人公が刈った。
		farm.work(deep.tx, deep.tz);
		pass(scene, 5, () => worker.condition === "idle");
		expect(worker.condition).toBe("idle");
		expect(worker.stop).toBeNull();
	});

	it("brings home what they could cut, though some of it lay out of reach", () => {
		const scene = startVillage(withPlan([{ ...REAP, at: { tx: 60, tz: 25, width: 1, depth: 4 } }, PUT]));
		const { farm, village, worker } = scene;
		// (60, 26) に岩を残して、その奥の 2 マスを閉ざす。
		const blocked = [0, 1, 2, 3].map((row) => farm.tiles[25 + row]?.[60]);
		for (const [row, tile] of blocked.entries()) if (tile !== undefined) tile.deco = row === 1 ? "rock" : "weeds";
		pass(scene, 120, () => worker.condition === "done" || worker.stop !== null);
		expect(worker.condition).toBe("done");
		expect(village.stores.stock(YARD.id, "grass")).toBe(2);
		village.dawn();
		pass(scene, 60, () => worker.stop !== null);
		expect(worker.stop).toEqual({ why: "cutOff" });
	});

	it("fetches as many as the card says, and no fewer", () => {
		const scene = startVillage({ ...withPlan([TAKE_FIVE]), ...yard(3) });
		const { village, worker } = scene;
		pass(scene, 20, () => worker.stop !== null);
		expect(worker.stop).toEqual({ why: "lacking", item: "grass" });
		expect(village.stores.stock(YARD.id, "grass"), "half of it is left there").toBe(3);
		village.stores.put(YARD.id, "grass", 4, { grass: 4 });
		pass(scene, 5, () => worker.condition === "done");
		expect(worker.items["grass"]).toBe(5);
		expect(village.stores.stock(YARD.id, "grass")).toBe(2);
		// もう持っているので、次の朝は取りに行かない。
		village.dawn();
		pass(scene, 5, () => worker.condition !== "working");
		expect(worker.condition).toBe("idle");
		expect(village.stores.stock(YARD.id, "grass")).toBe(2);
	});

	it("puts away and cuts only as many as the card says", () => {
		const scene = startVillage(
			withPlan([
				{ ...REAP, count: 4 },
				{ ...PUT, count: 3 },
			]),
		);
		pass(scene, 120, () => scene.worker.condition === "done");
		expect(scene.worker.items["grass"]).toBe(1);
		expect(scene.village.stores.stock(YARD.id, "grass")).toBe(3);
	});

	it("is not put off when the hero is quicker, or the work is for nobody", () => {
		const scene = startVillage(
			withPlan([
				{ ...PUT, item: "wheat" },
				{ ...REAP, at: { tx: 48, tz: 25, width: 1, depth: 1 } },
			]),
		);
		const { farm, worker } = scene;
		pass(scene, 20, () => worker.labouring);
		expect(worker.current?.do).toBe("reap");
		farm.work(48, 25);
		pass(scene, 20, () => worker.condition !== "working");
		expect(worker.condition).toBe("idle");
		expect(worker.justCut).toBeNull();
	});

	it("stops, and does not fail, when a card names a building that is not there", () => {
		const nowhere = { building: "b9" };
		for (const step of [
			{ ...PUT, at: nowhere },
			{ ...TAKE_FIVE, at: nowhere },
		]) {
			const scene = startVillage(withPlan([step], { items: { grass: 2 } }));
			pass(scene, 5, () => scene.worker.stop !== null);
			expect(scene.worker.stop).toEqual({ why: "cutOff" });
		}
	});

	it("stops when there is no way to the yard", () => {
		const { x, z } = tileCenter(33, 29);
		const farm = new Farm(VALLEY);
		// 橋が落ちていて、川を渡れない。
		const ways = {
			tiles: farm.tiles,
			blocked: farm.blocked.map((row, tz) => row.map((shut, tx) => shut || (tx === 43 && tz > 20 && tz < 26))),
		};
		const scene = startVillage(withPlan([PUT], { items: { grass: 2 }, x, z }), Object.assign(farm, ways));
		pass(scene, 5, () => scene.worker.stop !== null);
		expect(scene.worker.stop).toEqual({ why: "cutOff" });
	});
});

/** 札の範囲(`REAP`)に残っている草の数。 */
const ripe = ({ farm }: Scene) => ripeTiles(farm, { tx: 46, tz: 23, width: 5, depth: 5 }).length;
/** 置き場と、肥やしの山にある草の数。 */
const stocks = ({ village: { stores } }: Scene) => [YARD, COMPOST].map(({ id }) => stores.stock(id, "grass"));

describe("someone who does the same over and over", () => {
	it("clears the field without ever standing still, and then has nothing to do", () => {
		const scene = startVillage(withPlan([ROUND]));
		const { village, worker } = scene;
		const all = ripe(scene);
		expect(all).toBeGreaterThan(CARRY);
		const seen = new Set<string>();
		pass(scene, 300, () => {
			seen.add(worker.condition);
			return worker.condition === "idle";
		});
		expect([...seen]).toEqual(["working", "idle"]);
		expect(ripe(scene)).toBe(0);
		expect(stocks(scene)).toEqual([all - CARRY, CARRY]);
		expect(worker.current).toBeNull();
		expect(village.stopped).toEqual([worker]);
	});

	it("looks again after a while, and goes on when there is something to do", () => {
		const scene = startVillage({ ...withPlan([ROUND]), ...yard(3) }, new Farm(plantValley(5)));
		const { farm, village, worker } = scene;
		clearField(farm);
		pass(scene, 1, () => worker.condition === "idle");
		pass(scene, 12, () => worker.condition !== "idle");
		expect(worker.condition, "nothing has changed").toBe("idle");
		village.dawn();
		expect(worker.condition, "a new day is no reason to begin anew").toBe("idle");
		village.stores.put(YARD.id, "grass", 7, { grass: 7 });
		expect(pass(scene, 10, () => worker.condition === "working")).toBeLessThan(5.2);
		pass(scene, 30, () => worker.condition === "idle");
		expect(stocks(scene)).toEqual([0, 10]);
	});

	it("is done for the day after as many times as the card says", () => {
		const scene = startVillage(
			withPlan([
				{ do: "repeat", times: 2, steps: [{ ...REAP, count: 3 }, TO_COMPOST] },
				{ ...REAP, count: 1 },
			]),
		);
		const { village, worker } = scene;
		pass(scene, 200, () => worker.condition === "done");
		expect(worker.condition).toBe("done");
		expect(stocks(scene)).toEqual([0, 6]);
		expect(worker.items["grass"]).toBe(1);
		village.dawn();
		expect(worker.condition).toBe("working");
	});

	it("does otherwise when it is not so", () => {
		const choice: Step = { do: "if", when: FULL, steps: [TO_COMPOST], otherwise: [PUT] };
		for (const [stored, after] of [
			[0, [4, 0]],
			[12, [12, 4]],
		] as const) {
			const scene = startVillage({ ...withPlan([choice], { items: { grass: 4 } }), ...yard(stored) });
			pass(scene, 30, () => scene.worker.condition === "done");
			expect(stocks(scene)).toEqual(after);
		}
	});

	it("does not wait for what somebody else has just carried away", () => {
		const scene = startVillage({ ...withPlan([ROUND], {}, 0), ...yard(10) });
		const { village, worker } = scene;
		clearField(scene.farm);
		pass(scene, 5, () => worker.current?.do === "take");
		expect(worker.current?.do).toBe("take");
		village.stores.take(YARD.id, "grass", 8, {});
		pass(scene, 20, () => worker.condition !== "working");
		expect(worker.condition, "not stopped for want of grass").toBe("idle");
		expect(stocks(scene)).toEqual([2, 0]);
	});

	it("does not wait for it after a reload either, when all they did was to pass over a card", () => {
		const when: Question = { is: "atLeast", building: YARD.id, item: "grass", count: 10 };
		const steps: Step[] = [REAP, { ...TAKE_FIVE, count: 10 }, TO_COMPOST];
		const scene = startVillage({ ...withPlan([{ do: "if", when, steps, otherwise: [] }]), ...yard(10) });
		clearField(scene.farm);
		pass(scene, 0.1);
		expect(scene.worker.current?.do, "there is nothing to reap").toBe("take");
		scene.village.stores.take(YARD.id, "grass", 8, {});
		for (const now of [reload(scene), scene]) {
			pass(now, 20, () => now.worker.condition !== "working");
			expect(now.worker.condition).toBe("idle");
		}
	});

	it("shares the work with others who have the same plan, and nobody is left waiting", () => {
		const { plans } = withPlan([ROUND]);
		const others = ["youngWoman", "fisher"];
		const scene = startVillage({
			plans,
			residents: [YOUNG_MAN, ...others].flatMap((id) => withPlan([ROUND], { id }).residents),
		});
		const { farm, village } = scene;
		for (const id of others) {
			village.addWorker(id, new Wanderer(tileCenter(25, 32), 0, createRandom(1), farm.blocked));
		}
		const all = ripe(scene);
		const conditions = () => village.workers.map(({ condition }) => condition);
		pass(scene, 300, () => conditions().every((condition) => condition === "idle"));
		expect(conditions()).toEqual(["idle", "idle", "idle"]);
		expect(ripe(scene)).toBe(0);
		expect(stocks(scene).reduce((sum, count) => sum + count, 0)).toBe(all);
	});

	it("goes on inside of the same cards after the game was left", () => {
		const through = startVillage(withPlan([ROUND]));
		pass(through, 300, () => through.worker.condition === "idle");
		let broken = startVillage(withPlan([ROUND]));
		const depths = new Set<number>();
		for (let leave = 0; leave < 60 && broken.worker.condition !== "idle"; leave++) {
			const { worker } = broken;
			pass(broken, 3, () => worker.condition === "idle");
			depths.add(worker.draw()?.task?.marks.length ?? 0);
			broken = reload(broken);
			pass(broken, 0.1);
		}
		expect(depths).toContain(3);
		expect(broken.village.draw().buildings).toEqual(through.village.draw().buildings);
	});
});

describe("someone who is being shown a job", () => {
	it("keeps up with the hero, and watches them from close by", () => {
		const scene = startVillage();
		const { village, worker } = scene;
		village.teach(worker);
		expect(worker.condition).toBe("watching");
		const away = (hero: { x: number; z: number }) => Math.hypot(worker.x - hero.x, worker.z - hero.z);
		expect(away(ASIDE)).toBeGreaterThan(15);
		pass(scene, 60, () => away(ASIDE) < REACH);
		expect(away(ASIDE)).toBeLessThan(REACH);
		pass(scene, 1);
		expect(worker.moving).toBe(false);
		// 少し離れただけでは動かない。遠くへ行くと、ついて来る。
		const spot = { x: worker.x, z: worker.z };
		const near = { x: spot.x + 2.2, z: spot.z };
		pass(scene, 2, () => false, near);
		expect({ x: worker.x, z: worker.z }).toEqual(spot);
		const far = tileCenter(60, 23);
		pass(scene, 20, () => away(far) < REACH, far);
		expect(away(far)).toBeLessThan(REACH);
	});

	it("stays where they are when there is no way to the hero", () => {
		const scene = startVillage();
		scene.village.teach(scene.worker);
		const spot = { x: scene.worker.x, z: scene.worker.z };
		pass(scene, 3, () => false, tileCenter(60, 28));
		expect({ x: scene.worker.x, z: scene.worker.z }).toEqual(spot);
	});

	it("goes home when the hero thinks better of it, and strolls there as before", () => {
		const scene = startVillage();
		const { village, worker } = scene;
		const home = { x: worker.x, z: worker.z };
		village.teach(worker);
		pass(scene, 60, () => Math.hypot(worker.x - ASIDE.x, worker.z - ASIDE.z) < REACH);
		expect(worker.letsPass).toBe(true);
		worker.stopWatching();
		expect(worker.condition).toBe("strolling");
		expect(worker.letsPass, "until they are home").toBe(true);
		pass(scene, 60);
		expect(worker.letsPass).toBe(false);
		expect(Math.hypot(worker.x - home.x, worker.z - home.z)).toBeLessThan(3.5);
		expect(village.draw().residents).toEqual([]);
	});

	it("goes back to the job they had when nothing comes of it", () => {
		const scene = startVillage();
		const { village, worker } = scene;
		entrustMowing(scene);
		pass(scene, 30);
		village.teach(worker);
		expect(worker.current).toBeNull();
		village.show({ do: "take", item: "grass", count: 1, building: YARD.id });
		worker.stopWatching();
		expect(worker.cards).toHaveLength(2);
		pass(scene, 300, () => worker.condition === "done");
		expect(village.stores.stock(YARD.id, "grass")).toBe(CARRY);
	});

	it("keeps what they carry when they are given another job", () => {
		const scene = startVillage();
		const { village, worker } = scene;
		entrustMowing(scene);
		pass(scene, 60, () => (worker.items["grass"] ?? 0) >= 3);
		village.teach(worker);
		village.show({ do: "put", item: "grass", count: null, building: YARD.id });
		village.entrust(worker);
		pass(scene, 60, () => worker.condition === "done");
		expect(village.stores.stock(YARD.id, "grass")).toBe(3);
		expect(village.draw().plans).toHaveLength(1);
	});
});

describe("a worker in a save", () => {
	it("goes on with the same card, in the same place, with the same things in their hands", () => {
		const scene = startVillage(yard(8));
		entrustMowing(scene);
		pass(scene, 300, () => scene.worker.stop !== null);
		const again = reload(scene);
		const { worker } = again;
		expect({ x: worker.x, z: worker.z, facing: worker.facing }).toEqual({
			x: scene.worker.x,
			z: scene.worker.z,
			facing: scene.worker.facing,
		});
		expect(worker.items).toEqual(scene.worker.items);
		expect(worker.current?.do).toBe("put");
		// 止まった理由はセーブにない。札をもう一度やると、同じ理由で止まる。
		expect(worker.stop).toBeNull();
		pass(again, 2, () => worker.stop !== null);
		expect(worker.stop).toEqual({ why: "full", building: YARD.id });
	});

	it("gives the same result whether or not the game was left in between", () => {
		const through = startVillage();
		entrustMowing(through);
		pass(through, 300, () => through.worker.condition === "done");
		let broken = startVillage();
		entrustMowing(broken);
		for (let leave = 0; leave < 40 && broken.worker.condition !== "done"; leave++) {
			const { worker } = broken;
			pass(broken, 7, () => worker.condition === "done");
			broken = reload(broken);
		}
		expect(broken.worker.condition).toBe("done");
		expect(broken.village.draw().buildings).toEqual(through.village.draw().buildings);
	});

	it("who is done for the day is still done", () => {
		const scene = startVillage(withPlan([REAP, PUT], {}, 2));
		expect(scene.worker.condition).toBe("done");
	});

	it("begins at home when nobody can stand where they were", () => {
		const { x, z } = tileCenter(60, 9);
		const scene = startVillage(withPlan([REAP, PUT], { x, z }, 1));
		expect(scene.worker.x).not.toBeCloseTo(x);
		expect(scene.worker.current?.do).toBe("put");
	});

	it.each([
		["a card the plan does not have", [{ step: 7, round: 0, otherwise: false }]],
		["no mark", []],
		[
			"a mark inside of a card",
			[
				{ step: 1, round: 0, otherwise: false },
				{ step: 0, round: 0, otherwise: false },
			],
		],
	])("begins with the first card when the save says %s", (_name, marks) => {
		const scene = startVillage(withPlan([REAP, PUT], { task: { plan: "p1", marks, done: 3 } }));
		expect(scene.worker.current?.do).toBe("reap");
	});

	it.each([
		["a card that nobody can do yet", withPlan([{ ...REAP, do: "till" }])],
		["reaping something that does not grow yet", withPlan([{ ...REAP, item: "wheat" }, PUT])],
		["the same inside of another card", withPlan([{ do: "repeat", times: null, steps: [{ ...REAP, do: "till" }] }])],
		[
			"the same inside of an if",
			withPlan([{ do: "if", when: FULL, steps: [REAP], otherwise: [{ ...PUT, at: null }] }]),
		],
		["a card that says nothing of where", withPlan([{ ...PUT, at: null }])],
		["a card that says nothing of what", withPlan([{ ...PUT, item: null }])],
		["reaping in a building", withPlan([{ ...REAP, at: { building: YARD.id } }])],
		["a plan that is not there", { ...withPlan([REAP]), plans: [] }],
		["nothing to do", withPlan([REAP], { task: null })],
	])("is left alone, and kept as they are, with %s", (_name, village) => {
		const scene = startVillage(village);
		expect(scene.worker.condition).toBe("strolling");
		pass(scene, 5);
		expect(scene.village.draw()).toEqual({ buildings: [], ...village });
	});
});

/** 種から作った段取り。無い建物、無い品物、荒れ地でない範囲も混ぜる。 */
function randomSteps(seed: number): Step[] {
	const random = createRandom(seed);
	return Array.from({ length: randomInt(random, 0, 6) }, () => {
		const count = random() < 0.5 ? null : randomInt(random, 0, 15);
		const work = pick(random, ["reap", "reap", "put", "take"] as const);
		const item = work === "reap" || random() < 0.8 ? "grass" : "wheat";
		if (work !== "reap")
			return { do: work, item, count, at: { building: pick(random, [YARD.id, YARD.id, COMPOST.id, "b7"]) } };
		const [tx, tz] = [randomInt(random, 40, 74), randomInt(random, 12, 39)];
		return { do: work, item, count, at: { tx, tz, width: randomInt(random, 0, 9), depth: randomInt(random, 0, 9) } };
	});
}
/** 作業の札を、くり返しと「もし」の中に入れたもの。`depth` は、あと何段入れられるか。 */
function randomNest(random: () => number, work: readonly Step[], depth: number): Step[] {
	return Array.from({ length: randomInt(random, 0, 4) }, (): Step => {
		const roll = depth === 0 ? 1 : random();
		const inside = () => randomNest(random, work, depth - 1);
		const building = random() < 0.9 ? YARD.id : "b7";
		if (roll < 0.3) return { do: "repeat", times: random() < 0.5 ? null : randomInt(random, 0, 5), steps: inside() };
		if (roll > 0.6) return pick(random, work) ?? { do: "repeat", times: 2, steps: [] };
		const when: Question =
			random() < 0.3
				? { is: "full", building }
				: { is: pick(random, ["atLeast", "below"] as const), building, item: "grass", count: randomInt(random, 0, 13) };
		return { do: "if", when, steps: inside(), otherwise: inside() };
	});
}
const grassIn = ({ village: { stores }, worker }: Scene) =>
	stores.stock(YARD.id, "grass") + stores.stock(COMPOST.id, "grass") + (worker.items["grass"] ?? 0);

describe("plans of every kind", () => {
	it("never fail, never lose a thing, and always end in work, rest or a reason", () => {
		forEachSeed(60, (seed) => {
			const scene = startVillage(withPlan(randomSteps(seed)), new Farm(plantValley(seed)));
			const { village, worker } = scene;
			let cut = 0;
			const atRest = () => {
				if (worker.justCut !== null) cut++;
				return worker.condition === "done" || worker.condition === "idle" || worker.condition === "stopped";
			};
			for (let day = 0; day < 3; day++) {
				pass(scene, 120, atRest);
				expect(["done", "idle", "stopped"]).toContain(worker.condition);
				expect(grassIn(scene)).toBe(cut);
				expect(worker.items["grass"] ?? 0).toBeLessThanOrEqual(CARRY);
				village.dawn();
			}
			expect(reload(scene).village.draw()).toEqual(village.draw());
		});
	});

	it("never fail, hang or lose a thing either when cards stand inside of cards", () => {
		const seen = new Set<string>();
		// 谷を作るのは遅いので、4 つを使い回す。`Farm` は写しを取る。
		const valleys = [1, 2, 3, 4].map((seed) => plantValley(seed));
		forEachSeed(80, (seed) => {
			const steps = randomNest(createRandom(seed), randomSteps(seed), 3);
			const scene = startVillage(
				{ ...withPlan(steps), ...yard(seed % 13) },
				new Farm(pick(createRandom(seed), valleys) ?? VALLEY),
			);
			const { village, worker } = scene;
			let grass = grassIn(scene);
			const count = () => {
				if (worker.justCut !== null) grass++;
				return false;
			};
			for (let day = 0; day < 2; day++) {
				pass(scene, 60, count);
				seen.add(worker.condition);
				expect(grassIn(scene)).toBe(grass);
				expect(worker.items["grass"] ?? 0).toBeLessThanOrEqual(CARRY);
				expect(reload(scene).village.draw()).toEqual(village.draw());
				village.dawn();
			}
		});
		expect([...seen]).toEqual(expect.arrayContaining(["done", "idle", "stopped"]));
		expect(seen).not.toContain("strolling");
	});

	it("come out the same for the same seed", () => {
		forEachSeed([4, 9, 21], (seed) => {
			const [one, other] = [1, 2].map(() => {
				const scene = startVillage(withPlan(randomSteps(seed)), new Farm(plantValley(seed)));
				pass(scene, 60);
				return [scene.village.draw(), scene.farm.draw()];
			});
			expect(one).toEqual(other);
		});
	});
});
