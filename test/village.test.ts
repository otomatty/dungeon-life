import { describe, expect, it } from "vite-plus/test";
import { cardLimit, CARRY, Lesson, type Card, type Deed } from "../src/client/game/cards.ts";
import {
	complaint,
	CONVERSATIONS,
	describeAmount,
	describeCard,
	STORE_TALK,
	TALLY_TALK,
	WORK_TALK,
} from "../src/client/game/content.ts";
import { Farm } from "../src/client/game/farm.ts";
import {
	heightAt,
	isBlockedAt,
	MAP_DEPTH,
	MAP_WIDTH,
	NPCS,
	plantValley,
	STEP_HEIGHT,
	tileAt,
	tileCenter,
	YARD,
	COMPOST,
	type TilePos,
} from "../src/client/game/map.ts";
import { createRandom, pick } from "../src/client/game/random.ts";
import { findRoute, isBeside } from "../src/client/game/route.ts";
import { roomOf, Stores } from "../src/client/game/stores.ts";
import { TALLY, type Village } from "../src/client/game/village.ts";
import { Walker } from "../src/client/game/walker.ts";
import type { Worker } from "../src/client/game/worker.ts";
import {
	talkAtStore,
	talkWithPeddler,
	talkWithWorker as talkWithAnyWorker,
	type Talk,
} from "../src/client/game/workTalk.ts";
import { forEachSeed } from "./seeds.ts";
import { ASIDE, entrustMowing, FIELD, pass, startVillage, YOUNG_MAN } from "./work.ts";
import { BLOCKED, VALLEY } from "./valley.ts";

let opened = 0;
/** 住民との会話。段取りを開いた回数を `opened` に数える。 */
const talkWithWorker = (village: Village, worker: Worker) =>
	talkWithAnyWorker(village, worker, () => {
		opened++;
	});

const WAYS = { tiles: VALLEY, blocked: BLOCKED };
const isTile = (goal: TilePos) => (tile: TilePos) => tile.tx === goal.tx && tile.tz === goal.tz;

describe("the way from one tile to another", () => {
	it("leads over tiles that lie side by side and can be walked on", () => {
		const from = { tx: 33, tz: 29 };
		const goal = { tx: 48, tz: 23 };
		const route = findRoute(WAYS, from, isTile(goal));
		if (route === null) throw new Error("道がありません。");
		expect(route.at(-1)).toEqual(goal);
		let last = from;
		for (const tile of route) {
			expect(Math.abs(tile.tx - last.tx) + Math.abs(tile.tz - last.tz)).toBe(1);
			expect(BLOCKED[tile.tz]?.[tile.tx]).toBe(false);
			last = tile;
		}
	});

	it("is no way at all when they already stand where it ends", () => {
		expect(findRoute(WAYS, { tx: 50, tz: 21 }, isTile({ tx: 50, tz: 21 }))).toEqual([]);
	});

	it("is not there when nobody can get to the other end", () => {
		expect(findRoute(WAYS, { tx: 50, tz: 21 }, isTile({ tx: 60, tz: 9 }))).toBeNull();
	});

	it("puts only what is within a stride beside someone", () => {
		expect(isBeside(WAYS, { tx: 47, tz: 23 }, YARD)).toBe(true);
		expect(isBeside(WAYS, { tx: 46, tz: 23 }, YARD)).toBe(false);
		expect(isBeside(WAYS, { tx: YARD.tx, tz: YARD.tz }, YARD)).toBe(false);
		// (48, 13) は、畑より 1 段高い崖の上。すぐ南の (48, 14) は荒れ地。
		expect(isBeside(WAYS, { tx: 48, tz: 13 }, { tx: 48, tz: 14 })).toBe(false);
	});
});

describe("walking along a route", () => {
	it("never leads through a wall, a tree or over the edge of a terrace, wherever it goes", () => {
		forEachSeed(25, (seed) => {
			const random = createRandom(seed);
			const farm = new Farm(plantValley(seed));
			const [from, to] = [pick(random, NPCS), pick(random, NPCS)];
			if (from === undefined || to === undefined) throw new Error("住人がいません。");
			const start = findRoute(farm, { tx: 50, tz: 21 }, (tile) => isBeside(farm, tile, from))?.at(-1);
			if (start === undefined) throw new Error("始める所がありません。");
			const route = findRoute(farm, start, (tile) => isBeside(farm, tile, to));
			if (route === null) throw new Error("道がありません。");
			const walker = new Walker({ ...tileCenter(start.tx, start.tz), facing: "down" }, farm.blocked);
			walker.setOut(route);
			let height = heightAt(walker.x, walker.z);
			let arrived = false;
			for (let step = 0; step < 4000 && !arrived; step++) {
				arrived = walker.walk(0.05, 2.2);
				expect(isBlockedAt(walker.x, walker.z, farm.blocked)).toBe(false);
				const now = heightAt(walker.x, walker.z);
				expect(Math.abs(now - height)).toBeLessThanOrEqual(STEP_HEIGHT);
				height = now;
			}
			expect(arrived).toBe(true);
			expect(isBeside(farm, walker.tile, to)).toBe(true);
		});
	});

	it("takes the short cut over open ground instead of walking in corners", () => {
		const route = [
			{ tx: 51, tz: 23 },
			{ tx: 52, tz: 23 },
			{ tx: 52, tz: 24 },
			{ tx: 53, tz: 24 },
		];
		const walker = new Walker({ ...tileCenter(50, 23), facing: "up" }, BLOCKED);
		walker.setOut(route);
		const straight = Math.hypot(3, 1);
		// まっすぐ歩けば着く時間で、着いている。
		expect(walker.walk(straight + 0.01, 1)).toBe(true);
		expect(walker.facing).toBe("right");
		expect(walker.moving).toBe(true);
		expect(walker.walk(1, 1)).toBe(true);
		expect(walker.moving).toBe(false);
	});
});

describe("the yard", () => {
	it("takes in grass until it is full, and nothing else", () => {
		const stores = new Stores([]);
		const hands: Record<string, number> = { grass: 15, stone: 2 };
		expect(stores.put(YARD.id, "stone", 2, hands)).toBe(0);
		expect(stores.put(YARD.id, "grass", 3, hands)).toBe(3);
		expect(stores.put(YARD.id, "grass", 99, hands)).toBe(9);
		expect(stores.space(YARD.id, "grass")).toBe(0);
		expect(hands).toEqual({ grass: 3, stone: 2 });
		expect(stores.take(YARD.id, "grass", 5, hands)).toBe(5);
		expect(stores.take(YARD.id, "wood", 5, hands)).toBe(0);
		expect(hands).toEqual({ grass: 8, stone: 2 });
		expect(stores.fill(YARD.id)).toEqual({ total: 7, room: 12 });
	});

	it("answers what a plan asks about it", () => {
		const stores = new Stores([]);
		const about = { building: YARD.id, item: "grass", count: 10 };
		const answers = () =>
			[{ is: "atLeast", ...about } as const, { is: "below", ...about } as const, { is: "full", ...about } as const].map(
				(question) => stores.isSo(question),
			);
		expect(answers()).toEqual([false, true, false]);
		stores.put(YARD.id, "grass", 10, { grass: 10 });
		expect(answers()).toEqual([true, false, false]);
		stores.put(YARD.id, "grass", 2, { grass: 2 });
		expect(answers()).toEqual([true, false, true]);
		// 無い建物については、何も当てはまらない。
		expect(stores.isSo({ is: "full", building: "b1" })).toBe(false);
		expect(stores.isSo({ is: "below", building: "b1", item: "grass", count: 5 })).toBe(false);
	});

	it("is not there under another name", () => {
		const stores = new Stores([]);
		const hands = { grass: 5 };
		expect(stores.place("b1")).toBeNull();
		expect(stores.fill("b1")).toEqual({ total: 0, room: 0 });
		expect(stores.stock("b1", "grass")).toBe(0);
		expect(stores.put("b1", "grass", 5, hands)).toBe(0);
		expect(hands).toEqual({ grass: 5 });
	});

	it("comes into the save once it has been used, beside the buildings that are there already", () => {
		const barn = { id: "b1", kind: "barn", place: null, level: 2, work: 0, items: { wheat: 4 } };
		const stores = new Stores([barn]);
		expect(stores.draw()).toEqual([barn]);
		stores.put(YARD.id, "grass", 2, { grass: 2 });
		const used = { id: YARD.id, kind: "yard", place: null, level: 1, work: 0, items: { grass: 2 } };
		expect(stores.draw()).toEqual([barn, used]);
		const again = new Stores([{ ...used, level: 3 }]);
		again.take(YARD.id, "grass", 2, {});
		expect(again.draw()).toEqual([{ ...used, level: 3, items: { grass: 0 } }]);
	});
});

const cut = (tx: number, tz: number) => ({ do: "reap", item: "grass", at: { tx, tz } }) as const;
describe("the compost", () => {
	it("takes in any amount of grass, and is never full", () => {
		const stores = new Stores([]);
		const hands = { grass: 500, wood: 1 };
		expect(stores.put(COMPOST.id, "grass", 500, hands)).toBe(500);
		expect(stores.put(COMPOST.id, "wood", 1, hands)).toBe(0);
		expect(stores.isSo({ is: "full", building: COMPOST.id })).toBe(false);
		expect(stores.take(COMPOST.id, "grass", 20, hands)).toBe(20);
		expect(stores.draw()).toEqual([
			{ id: COMPOST.id, kind: "compost", place: null, level: 1, work: 0, items: { grass: 480 } },
		]);
	});

	it("is an old pen that nobody uses, until the hero is told what it is good for", () => {
		const hands = { grass: 5 };
		const stores = new Stores([], false);
		expect(stores.isInUse(COMPOST.id)).toBe(false);
		expect(stores.isInUse(YARD.id)).toBe(true);
		expect(stores.put(COMPOST.id, "grass", 5, hands)).toBe(0);
		const talk = talkAtStore(COMPOST, stores, hands, () => {});
		expect(talk).toEqual({ speaker: STORE_TALK.unusedName, lines: [STORE_TALK.unused] });
		stores.compostInUse = true;
		expect(stores.put(COMPOST.id, "grass", 5, hands)).toBe(5);
		// 一度使い始めた山は、割り符のないセーブでも使える。積んだ草が取り出せなくならないように。
		expect(new Stores(stores.draw(), false).isInUse(COMPOST.id)).toBe(true);
	});

	it("says that there is always room", () => {
		const stores = new Stores([]);
		const talk = () => talkAtStore(COMPOST, stores, {}, () => {});
		expect(talk()).toMatchObject({ speaker: "肥やしの山", lines: ["何も積んでいない。いくらでも積める。"] });
		stores.put(COMPOST.id, "grass", 24, { grass: 24 });
		expect(talk().lines).toEqual(["24積んである。まだまだ積める。"]);
		expect(talk().choices?.map(({ label }) => label)).toEqual(["草を取り出す(24)", "やめる"]);
	});
});

const put = { do: "put", item: "grass", count: null, building: YARD.id } as const;
const take = (count: number) => ({ do: "take", item: "grass", count, building: YARD.id }) as const;

const MOW: Card = { do: "reap", item: "grass", count: null, at: { tx: 46, tz: 23, width: 5, depth: 5 } };
const SHOWN: Card = { do: "put", item: "grass", count: null, at: { building: YARD.id } };
const round = (times: number | null, ...steps: Card[]): Card => ({ do: "repeat", times, steps });
/** `known` の段取りを知っている人に、置き場へ置くのを見せたあとの札。 */
const after = (known: readonly Card[]) => {
	const lesson = new Lesson(9, known);
	expect(lesson.further).toBe(known.length > 0);
	expect(lesson.cards).toEqual(known);
	lesson.watch(put);
	return lesson.cards;
};

describe("learning by watching", () => {
	it("takes in the land around the tile that was shown", () => {
		const lesson = new Lesson(6);
		expect(lesson.watch(cut(48, 25))).toBe("new");
		expect(lesson.cards).toEqual([
			{ do: "reap", item: "grass", count: null, at: { tx: 46, tz: 23, width: 5, depth: 5 } },
		]);
	});

	it("keeps that land on the map", () => {
		const lesson = new Lesson(6);
		lesson.watch(cut(0, 1));
		lesson.watch(cut(MAP_WIDTH - 1, MAP_DEPTH - 1));
		expect(lesson.seen.map(({ at }) => at)).toEqual([
			{ tx: 0, tz: 0, width: 3, depth: 4 },
			{ tx: MAP_WIDTH - 3, tz: MAP_DEPTH - 3, width: 3, depth: 3 },
		]);
	});

	it("needs no new card for more of the same, but one for another place and one for doing it again later", () => {
		const lesson = new Lesson(7);
		expect([cut(48, 25), cut(49, 25), cut(50, 27), cut(51, 25)].map((deed) => lesson.watch(deed))).toEqual([
			"new",
			"known",
			"known",
			"new",
		]);
		expect([put, put, take(2), take(4), cut(51, 25)].map((deed) => lesson.watch(deed))).toEqual([
			"new",
			"known",
			"new",
			"known",
			"new",
		]);
		expect([put, { ...put, item: "wheat" }].map((deed) => lesson.watch(deed))).toEqual(["new", "new"]);
		expect(lesson.cards).toHaveLength(7);
	});

	it("is over once there is no more room in their head", () => {
		const lesson = new Lesson(2);
		lesson.watch(cut(48, 25));
		lesson.watch(put);
		expect(lesson.watch(put)).toBe("known");
		expect(lesson.watch(take(1))).toBe("tooMuch");
		expect(lesson.cards).toHaveLength(2);
	});

	it("asks for no more than anyone can carry", () => {
		const lesson = new Lesson(6);
		lesson.watch(take(12));
		expect(lesson.seen[0]?.count).toBe(CARRY);
	});

	it("goes on after the cards they know, inside of the last one that never ends", () => {
		expect(after([])).toEqual([SHOWN]);
		expect(after([MOW])).toEqual([MOW, SHOWN]);
		expect(after([round(3, MOW)])).toEqual([round(3, MOW), SHOWN]);
		// 「ずっと」の後ろに置いた札には、いつまでも来ない。
		expect(after([round(null, MOW)])).toEqual([round(null, MOW, SHOWN)]);
		expect(after([MOW, round(null, round(null, MOW))])).toEqual([MOW, round(null, round(null, MOW, SHOWN))]);
	});

	it("counts the cards they know, those inside of others too", () => {
		const when = { is: "full", building: YARD.id } as const;
		const known: Card[] = [{ do: "repeat", times: 2, steps: [{ do: "if", when, steps: [MOW], otherwise: [MOW] }] }];
		const lesson = new Lesson(5, known);
		expect([lesson.watch(put), lesson.watch(take(3))]).toEqual(["new", "tooMuch"]);
	});

	it("leaves more room in their head as the village grows", () => {
		expect([1, 2, 3, 6].map((stage) => cardLimit(stage))).toEqual([6, 12, 20, 20]);
	});
});

/** 段取りを持つかもしれない、もう 1 人の住人。 */
const other = (task: string | null) => ({
	...tileCenter(20, 24),
	id: "oldWoman",
	facing: "down" as const,
	home: null,
	skills: {},
	items: {},
	task: task === null ? null : { plan: task, marks: [], done: 0 },
});

describe("the village", () => {
	it("has nobody who watches until someone is asked", () => {
		const { village, worker } = startVillage();
		expect(village.watcher).toBeNull();
		expect(village.show({ do: "reap", item: "grass", at: FIELD })).toBeNull();
		expect(worker.see({ do: "reap", item: "grass", at: FIELD })).toBeNull();
		expect(village.entrust(worker)).toBe(false);
		village.teach(worker);
		expect(village.watcher).toBe(worker);
		expect(worker.limit).toBe(6);
		expect(village.entrust(worker), "nothing has been shown yet").toBe(false);
	});

	it("lets only one at a time watch", () => {
		const scene = startVillage();
		const { village, worker } = scene;
		village.teach(worker);
		village.teach(worker);
		expect(village.watcher).toBe(worker);
		expect(worker.cards).toEqual([]);
		expect(worker.condition).toBe("watching");
	});

	it("drops a plan nobody works by any more, and keeps one that someone else has", () => {
		const plans = [{ id: "p1", steps: [] }];
		const his = { ...other("p1"), id: YOUNG_MAN };
		for (const [task, left] of [
			["p1", ["p1", `plan-${YOUNG_MAN}`]],
			[null, [`plan-${YOUNG_MAN}`]],
		] as const) {
			const scene = startVillage({ plans, residents: [other(task), his] });
			entrustMowing(scene);
			const drawn = scene.village.draw();
			expect(drawn.plans.map(({ id }) => id)).toEqual(left);
			expect(drawn.residents.map(({ id }) => id)).toEqual(["oldWoman", YOUNG_MAN]);
			expect(drawn.residents[0]).toEqual(other(task));
		}
	});

	it("tells of nobody and nothing while nothing has happened", () => {
		const scene = startVillage();
		pass(scene, 5);
		expect(scene.village.draw()).toEqual({ buildings: [], residents: [], plans: [] });
	});
});

/** 選択肢を選ぶ。 */
function choose(talk: Talk | null, label: string): Talk | null {
	const choice = talk?.choices?.find((one) => one.label.startsWith(label));
	if (choice === undefined) throw new Error(`選択肢「${label}」がありません。`);
	return choice.choose();
}
const labels = (talk: Talk) => talk.choices?.map(({ label }) => label);

describe("talking about work", () => {
	const { ask } = WORK_TALK;

	it("begins with a question, goes on while they watch, and ends with their word", () => {
		const scene = startVillage();
		const { village, worker } = scene;
		const talk = () => talkWithWorker(village, worker);
		expect(talk()).toMatchObject({ speaker: "若者", lines: CONVERSATIONS[YOUNG_MAN]?.lines });
		expect(choose(talk(), ask.nothing)).toBeNull();
		expect(village.watcher).toBeNull();
		expect(choose(talk(), ask.watch)?.lines).toEqual(WORK_TALK.watching);
		expect(village.watcher).toBe(worker);
		expect(labels(talk())).toEqual([ask.more, ask.giveUp]);
		expect(choose(talk(), ask.more)).toBeNull();
		village.show({ do: "reap", item: "grass", at: FIELD });
		expect(talk().lines).toEqual(WORK_TALK.seen(1));
		expect(choose(talk(), ask.again)?.lines).toEqual(WORK_TALK.watchingAgain);
		expect(worker.cards).toEqual([]);
		village.show({ do: "reap", item: "grass", at: FIELD });
		const answer = choose(talk(), ask.entrust);
		expect(answer?.lines[0]).toBe("引き受けたよ。");
		expect(answer?.choices).toEqual([]);
		expect(worker.condition).toBe("working");
	});

	it("can be given up", () => {
		const { village, worker } = startVillage();
		village.teach(worker);
		expect(choose(talkWithWorker(village, worker), ask.giveUp)).toBeNull();
		expect(village.watcher).toBeNull();
	});

	it("tells how they are getting on, and lets the hero show them something else", () => {
		const scene = startVillage();
		const { village, worker } = scene;
		const talk = () => talkWithWorker(village, worker);
		entrustMowing(scene);
		expect(talk().lines).toEqual([WORK_TALK.news.working]);
		pass(scene, 300, () => worker.condition === "done");
		expect(talk().lines).toEqual([WORK_TALK.news.done]);
		village.stores.put(YARD.id, "grass", 2, { grass: 2 });
		village.dawn();
		pass(scene, 300, () => worker.stop !== null);
		expect(talk().lines[0]).toContain("置き場がいっぱいで、置けないよ");
		const hands = {};
		village.stores.take(YARD.id, "grass", 12, hands);
		pass(scene, 20, () => worker.condition === "done");
		village.dawn();
		pass(scene, 20, () => worker.condition === "idle");
		expect(talk().lines).toEqual([WORK_TALK.news.idle]);
		expect(choose(talk(), ask.another)?.lines).toEqual(WORK_TALK.watching);
		expect(village.watcher).toBe(worker);
	});

	it("says what is the matter in the words of the village", () => {
		expect(complaint({ why: "lacking", item: "grass" })).toBe("草が足りないんだ");
		expect(complaint({ why: "lacking", item: "rye" })).toBe("ryeが足りないんだ");
		expect(complaint({ why: "cutOff" })).toBe("あそこまで行けないよ");
	});

	it("names the cards by what is done, with what, and where", () => {
		const at = { building: YARD.id };
		const cards: Card[] = [
			{ do: "reap", item: "grass", count: null, at: { tx: 1, tz: 1, width: 5, depth: 5 } },
			{ do: "put", item: "grass", count: null, at },
			{ do: "take", item: "grass", count: 5, at },
		];
		expect(cards.map((card) => describeCard(card))).toEqual([
			"刈る 草・荒れ地",
			"置く 草・置き場",
			"取る 草 5・置き場",
		]);
	});
});

/** 置き場がいっぱいで、若者が止まっている村。 */
function stuck() {
	const scene = startVillage({
		buildings: [{ id: YARD.id, kind: "yard", place: null, level: 1, work: 0, items: { grass: 12 } }],
	});
	entrustMowing(scene);
	pass(scene, 300, () => scene.worker.stop !== null);
	return scene;
}

describe("the tally stick", () => {
	const { ask } = WORK_TALK;
	it("comes from the peddler, once someone did not know where to put things", () => {
		const calm = startVillage().village;
		const own = CONVERSATIONS["peddler"];
		expect(talkWithPeddler(calm, {})).toEqual(own);

		const { village, worker } = stuck();
		expect(talkWithWorker(village, worker).lines).toContain(WORK_TALK.askPeddler);
		// 先に片づけてしまっても、行商人はその話を聞いている。
		village.stores.take(YARD.id, "grass", 12, {});
		const hands: Record<string, number> = {};
		const offer = talkWithPeddler(village, hands);
		expect(offer.lines).toEqual(TALLY_TALK.offer);
		expect(village.hasTally).toBe(false);
		expect(choose(offer, TALLY_TALK.accept)).toMatchObject({ speaker: own?.speaker, lines: TALLY_TALK.given });
		expect(hands).toEqual({ [TALLY]: 1 });
		expect(village.hasTally).toBe(true);
		expect(village.stores.isInUse(COMPOST.id)).toBe(true);
		expect(talkWithPeddler(village, hands)).toEqual(own);
	});

	it("lets the hero put a plan right, and show how it goes on", () => {
		const scene = stuck();
		const { village, worker } = scene;
		opened = 0;
		const talk = () => talkWithWorker(village, worker);
		expect(labels(talk())).toEqual([ask.another, ask.nothing]);
		village.receiveTally();
		expect(talk().lines).toHaveLength(1);
		expect(labels(talk())).toEqual([ask.edit, ask.next, ask.another, ask.nothing]);
		expect(choose(talk(), ask.edit)).toBeNull();
		expect(opened).toBe(1);

		expect(choose(talk(), ask.next)?.lines).toEqual(WORK_TALK.watchingOn);
		expect(worker.cards).toHaveLength(2);
		expect(worker.limit, "there is more room in their head").toBe(12);
		expect(talk().lines, "nothing new yet").toEqual(WORK_TALK.nothingSeen);
		village.show(take(10));
		expect(talk().lines).toEqual(WORK_TALK.seen(1));
		expect(choose(talk(), ask.again)?.lines).toEqual(WORK_TALK.watchingAgain);
		expect(worker.cards, "only what was shown this time is forgotten").toHaveLength(2);
		village.show(take(10));
		village.show({ ...put, building: COMPOST.id });
		choose(talk(), ask.entrust);
		expect(worker.cards.map((card) => describeCard(card))).toEqual([
			"刈る 草・荒れ地",
			"置く 草・置き場",
			"取る 草 10・置き場",
			"置く 草・肥やしの山",
		]);
		expect(worker.condition).toBe("working");
	});

	it("tells of the numbers on the cards by themselves, too", () => {
		const repeat: Card = { do: "repeat", times: null, steps: [] };
		expect([describeAmount(repeat, null), describeAmount(repeat, 3)]).toEqual(["ずっと", "3回"]);
		const fetch: Card = { do: "take", item: "grass", count: 5, at: { building: YARD.id } };
		expect([describeAmount(fetch, null), describeAmount(fetch, 5)]).toEqual(["あるだけ", "5"]);
		expect([roomOf(YARD.id), roomOf("barn")]).toEqual([12, 0]);
	});
});

describe("a plan that is being put right", () => {
	it("keeps the one who works by it waiting, and only them", () => {
		const scene = startVillage({}, undefined, true);
		const { village, worker } = scene;
		entrustMowing(scene);
		pass(scene, 3);
		const before = { x: worker.x, z: worker.z, cards: worker.cards };
		village.takePlan(worker);
		pass(scene, 5);
		expect({ x: worker.x, z: worker.z, cards: worker.cards }).toEqual(before);
		expect(worker.moving).toBe(false);
		// やめれば、いまの続きから働く。
		const { marks } = worker.draw()?.task ?? {};
		village.returnPlan(worker, null);
		expect(worker.draw()?.task?.marks).toEqual(marks);
		pass(scene, 5);
		expect(worker.x !== before.x || worker.z !== before.z).toBe(true);
	});

	it("is begun from the top once it is different, with what they carry still in their hands", () => {
		const scene = startVillage({}, undefined, true);
		const { village, worker } = scene;
		entrustMowing(scene);
		pass(scene, 300, () => (worker.items["grass"] ?? 0) >= 4);
		const edit = village.takePlan(worker);
		expect(edit.limit).toBe(12);
		village.returnPlan(worker, edit);
		expect(worker.cards, "nothing was changed").toHaveLength(2);

		const second = village.takePlan(worker);
		second.add("repeat");
		second.press(second.rows[0]?.key ?? "");
		village.returnPlan(worker, second);
		expect(worker.items["grass"]).toBe(4);
		expect(worker.cards.map(({ do: kind }) => kind)).toEqual(["repeat"]);
		expect(worker.draw()?.task).toMatchObject({ plan: `plan-${YOUNG_MAN}`, marks: [{ step: 0 }], done: 0 });
		expect(village.draw().plans).toEqual([{ id: `plan-${YOUNG_MAN}`, steps: worker.cards }]);

		// 直す前の形は、あとで開いたときにも戻せる。
		const third = village.takePlan(worker);
		third.undo();
		expect(third.cards.map(({ do: kind }) => kind)).toEqual(["reap", "put"]);
		village.returnPlan(worker, third);
		expect(worker.cards).toHaveLength(2);
	});

	it("goes back to the job they had before they were shown another", () => {
		const scene = startVillage({}, undefined, true);
		const { village, worker } = scene;
		entrustMowing(scene);
		village.teach(worker);
		village.show(take(5));
		village.entrust(worker);
		const edit = village.takePlan(worker);
		edit.undo();
		expect(edit.cards.map(({ do: kind }) => kind)).toEqual(["reap", "put"]);
	});

	it("is not given back without a single card", () => {
		const scene = startVillage({}, undefined, true);
		const { village, worker } = scene;
		entrustMowing(scene);
		const edit = village.takePlan(worker);
		while (edit.size > 0) {
			edit.press(edit.rows[0]?.key ?? "");
			edit.remove();
		}
		village.returnPlan(worker, edit);
		expect(worker.cards).toHaveLength(2);
	});
});

describe("standing at the yard", () => {
	it("offers only what can be done there, and tells what was done", () => {
		const stores = new Stores([]);
		const hands: Record<string, number> = { grass: 15 };
		const deeds: unknown[] = [];
		const note = (deed: Deed) => {
			deeds.push(deed);
		};
		const talk = () => talkAtStore(YARD, stores, hands, note);
		expect(talk().lines).toEqual(["何も置いていない。12まで置ける。"]);
		expect(labels(talk())).toEqual(["草を置く(12)", STORE_TALK.leave]);
		expect(choose(talk(), "草を置く")).toBeNull();
		expect(talk().lines).toEqual(["12置いてある。もういっぱいだ。"]);
		expect(labels(talk())).toEqual(["草を取り出す(12)", STORE_TALK.leave]);
		expect(choose(talk(), "草を取り出す")).toBeNull();
		expect(hands["grass"]).toBe(15);
		expect(deeds).toEqual([
			{ do: "put", item: "grass", count: null, building: YARD.id },
			{ do: "take", item: "grass", count: 12, building: YARD.id },
		]);
		stores.put(YARD.id, "grass", 2, hands);
		expect(talk().lines).toEqual(["2置いてある。あと10置ける。"]);
		expect(choose(talk(), STORE_TALK.leave)).toBeNull();
		expect(talkAtStore(YARD, stores, {}, note).choices).toHaveLength(2);
	});
});

it("finds the tile under a point, also past the edges of the map", () => {
	expect(tileAt(ASIDE.x, ASIDE.z)).toEqual({ tx: 50, tz: 21 });
	expect(tileAt(-MAP_WIDTH / 2 - 0.1, 0).tx).toBe(-1);
});
