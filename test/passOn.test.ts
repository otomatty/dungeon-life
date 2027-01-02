import { describe, expect, it } from "vite-plus/test";
import type { Card } from "../src/client/game/cards.ts";
import { ASK, CONVERSATIONS, nameOf, saidBy, wordsOf } from "../src/client/game/content.ts";
import { Farm } from "../src/client/game/farm.ts";
import { COMPOST, NPCS, plantValley, STANDING_LOOKS, tileAt, tileCenter, YARD } from "../src/client/game/map.ts";
import { newGame } from "../src/client/game/newGame.ts";
import type { PlanEdit } from "../src/client/game/planEdit.ts";
import { createRandom, pick } from "../src/client/game/random.ts";
import { signsOf } from "../src/client/game/signs.ts";
import { TEACHABLE } from "../src/client/game/village.ts";
import { Wanderer } from "../src/client/game/wander.ts";
import { ripeTiles, type Worker } from "../src/client/game/worker.ts";
import { talkWithWorker as talkWithAnyWorker, type Talk } from "../src/client/game/workTalk.ts";
import { parseSaveData } from "../src/shared/save.ts";
import { forEachSeed } from "./seeds.ts";
import { VALLEY } from "./valley.ts";
import { entrustMowing, FIELD, join, pass, startVillage, YOUNG_MAN, type Scene } from "./work.ts";

// 住民が、ほかの住民に仕事を教える(#72)。

const [YOUNG_WOMAN, FISHER] = ["youngWoman", "fisher"];
const MOWING: readonly Card["do"][] = ["reap", "put"];

interface Trio extends Scene {
	woman: Worker;
	fisher: Worker;
}

/** 若者が荒れ地で働いていて、村の娘と漁師がいつもの所にいる村。 */
function startTrio(tallied = false): Trio {
	const scene = startVillage({}, undefined, tallied);
	const trio = { ...scene, woman: join(scene, YOUNG_WOMAN), fisher: join(scene, FISHER) };
	entrustMowing(scene);
	pass(scene, 300, () => (scene.worker.items["grass"] ?? 0) === 3);
	return trio;
}

const distance = (one: Worker, other: Worker) => Math.hypot(one.x - other.x, one.z - other.z);
const steps = (worker: Worker) => worker.jobCards.map((card) => card.do);
const talkWithWorker = ({ village }: Scene, worker: Worker) =>
	talkWithAnyWorker(village, worker, () => {
		throw new Error("段取りを開くはずがありません。");
	});
const labels = (talk: Talk | null) => talk?.choices?.map(({ label }) => label);
function choose(talk: Talk | null, label: string): Talk | null {
	const choice = talk?.choices?.find((one) => one.label === label);
	if (choice === undefined) throw new Error(`選択肢「${label}」がありません。`);
	return choice.choose();
}

/** `text` で始まる札を外す。 */
function takeAway(edit: PlanEdit, text: string) {
	const row = edit.rows.find((one) => one.text.startsWith(text));
	if (row === undefined) throw new Error(`「${text}」の札がありません。`);
	edit.press(row.key);
	edit.remove();
}

describe("a villager who tells another how a job is done", () => {
	it("walks over, talks with them for a while, and both of them work by the same cards then", () => {
		const trio = startTrio();
		const { village, worker, fisher } = trio;
		const learned: (Worker | null)[] = [];
		village.send(worker, fisher);
		expect(worker.condition).toBe("calling");
		expect(worker.visiting).toBe(fisher);
		expect(worker.current).toBeNull();
		expect(worker.letsPass).toBe(true);

		// 着くまで、相手はいつものように過ごしている。自分の仕事は止まる。
		pass(trio, 0.05);
		const walked = pass(trio, 60, () => {
			expect(worker.justCut).toBeNull();
			return worker.condition !== "calling";
		});
		expect(walked).toBeGreaterThan(8);
		expect(walked).toBeLessThan(25);
		expect([worker.condition, fisher.condition]).toEqual(["telling", "listening"]);
		expect(distance(worker, fisher)).toBeLessThan(1.5);
		expect(fisher.letsPass).toBe(true);
		expect(steps(fisher)).toEqual([]);

		const talked = pass(trio, 60, () => {
			if (worker.justTold !== null) learned.push(worker.justTold);
			return worker.condition !== "telling";
		});
		expect(talked).toBeGreaterThan(2);
		expect(talked).toBeLessThan(6);
		expect(learned).toEqual([fisher]);
		expect([worker.condition, fisher.condition]).toEqual(["working", "working"]);
		expect(steps(fisher)).toEqual(MOWING);
		expect(worker.items["grass"], "what they carried is still in their hands").toBe(3);
		pass(trio, 1);
		expect(worker.justTold).toBeNull();

		// 2 人とも荒れ地へ行き、刈り始める。
		const cut = new Set<string>();
		pass(trio, 120, () => {
			for (const one of village.workers) if (one.justCut !== null) cut.add(one.id);
			return cut.size === 2;
		});
		expect([...cut].toSorted()).toEqual([FISHER, YOUNG_MAN]);
	});

	it("gives them a plan of their own: putting one of them right leaves the other as it was", () => {
		const trio = startTrio(true);
		const { village, worker, woman } = trio;
		village.send(worker, woman);
		pass(trio, 60, () => woman.condition === "working");
		const edit = village.takePlan(woman);
		takeAway(edit, "置く");
		expect(village.returnPlan(woman, edit)).toBe(true);
		expect(steps(woman)).toEqual(["reap"]);
		expect(steps(worker)).toEqual(MOWING);
		const { plans, residents } = village.draw();
		expect(plans.map(({ id }) => id)).toEqual(["plan-youngMan", "plan-youngWoman"]);
		expect(residents.map(({ id, task }) => [id, task?.plan])).toEqual([
			[YOUNG_MAN, "plan-youngMan"],
			[YOUNG_WOMAN, "plan-youngWoman"],
		]);
	});

	it("finds them where they work, and the job they had can be had back", () => {
		const trio = startTrio(true);
		const { village, worker, woman, fisher } = trio;
		village.teach(woman);
		village.show({ do: "take", item: "grass", count: 1, building: YARD.id });
		village.show({ do: "put", item: "grass", count: null, building: COMPOST.id });
		village.entrust(woman);
		village.send(worker, fisher);
		pass(trio, 60, () => fisher.condition === "working");
		village.send(fisher, woman);
		pass(trio, 90, () => fisher.condition === "working");
		expect(steps(woman)).toEqual(MOWING);
		const edit = village.takePlan(woman);
		expect(edit.canUndo).toBe(true);
		edit.undo();
		village.returnPlan(woman, edit);
		expect(steps(woman)).toEqual(["take", "put"]);
	});

	it("goes back to work when they are told not to go, on the way as well as while they talk", () => {
		for (const moment of ["calling", "telling"] as const) {
			const trio = startTrio();
			const { village, worker, woman } = trio;
			village.send(worker, woman);
			pass(trio, 60, () => worker.condition === moment);
			pass(trio, 1);
			worker.turnBack();
			expect([worker.condition, woman.condition]).toEqual(["working", "strolling"]);
			pass(trio, 10);
			expect([worker.condition, woman.condition]).toEqual(["working", "strolling"]);
			expect(steps(woman)).toEqual([]);
			worker.turnBack();
			expect(worker.condition, "there is nobody to turn back from").toBe("working");
		}
	});

	it("does not come any more once the hero shows the other something themselves", () => {
		const trio = startTrio();
		const { village, worker, woman } = trio;
		village.send(worker, woman);
		pass(trio, 60, () => worker.condition === "telling");
		village.teach(woman);
		expect([worker.condition, woman.condition]).toEqual(["working", "watching"]);
		// 教えに行く人に見せたときも、教えるのはやめる。
		woman.stopWatching();
		village.send(worker, woman);
		village.teach(worker);
		worker.stopWatching();
		expect(worker.visiting).toBeNull();
		expect(worker.condition).toBe("working");
	});

	it("waits beside them while the hero puts their plan right", () => {
		const trio = startTrio(true);
		const { village, worker, woman, fisher } = trio;
		village.send(worker, woman);
		pass(trio, 60, () => woman.condition === "working");
		village.send(worker, fisher);
		pass(trio, 60, () => fisher.condition === "working");
		village.send(worker, woman);
		const edit = village.takePlan(woman);
		pass(trio, 60);
		expect(worker.condition).toBe("calling");
		expect(distance(worker, woman)).toBeLessThan(1.5);
		takeAway(edit, "置く");
		village.returnPlan(woman, edit);
		pass(trio, 10, () => worker.condition === "telling");
		pass(trio, 10, () => worker.condition !== "telling");
		expect(steps(woman)).toEqual(MOWING);
	});

	it("stops and says so when there is no way to them, and goes on once there is", () => {
		const scene = startVillage();
		const { farm, village, worker } = scene;
		// 道のすぐ南の、まだ開いていない荒れ地に立っている人。
		const shut = ripeTiles(farm, { tx: 46, tz: 25, width: 5, depth: 1 }).find(
			({ tx, tz }) => farm.blocked[tz]?.[tx] === true,
		);
		if (shut === undefined) throw new Error("ふさがった荒れ地がありません。");
		const { x, z } = tileCenter(shut.tx, shut.tz);
		const woman = village.addWorker(YOUNG_WOMAN, new Wanderer({ x, z }, 0, createRandom(1), farm.blocked));
		entrustMowing(scene, { tx: 60, tz: 25 });
		village.send(worker, woman);
		pass(scene, 5);
		expect([worker.condition, worker.stop, worker.moving]).toEqual(["stopped", { why: "cutOff" }, false]);
		expect(village.stopped).toEqual([worker]);
		expect(talkWithWorker(scene, worker)).toMatchObject({ lines: [wordsOf(YOUNG_MAN).stopped({ why: "cutOff" })] });
		expect(labels(talkWithWorker(scene, worker))).toEqual([ASK.giveUp, ASK.nothing]);
		while (farm.jobAt(shut.tx, shut.tz) !== null) farm.work(shut.tx, shut.tz);
		pass(scene, 60, () => worker.condition === "telling");
		expect(worker.condition).toBe("telling");
		expect(worker.stop).toBeNull();
	});

	it("is back at work after the game was left on the way", () => {
		const trio = startTrio();
		const { farm, village, worker, woman } = trio;
		village.send(worker, woman);
		pass(trio, 60, () => worker.condition === "telling");
		const game = newGame(1);
		const read = parseSaveData(
			JSON.parse(JSON.stringify({ ...game, village: { ...game.village, ...village.draw() } })),
		);
		if (read === null) throw new Error("書いたセーブを読めません。");
		expect(read.village.residents.map(({ id }) => id)).toEqual([YOUNG_MAN]);
		const again = startVillage(read.village, farm);
		expect(again.worker.condition).toBe("working");
		expect(tileAt(again.worker.x, again.worker.z)).toEqual(tileAt(worker.x, worker.z));
		expect(join(again, YOUNG_WOMAN).condition).toBe("strolling");
	});
});

describe("whom they can tell", () => {
	it("is everyone who is not learning or teaching already, as soon as they have a job themselves", () => {
		const scene = startVillage();
		const { village, worker } = scene;
		const [woman, fisher] = [join(scene, YOUNG_WOMAN), join(scene, FISHER)];
		expect(village.pupilsOf(worker)).toEqual([]);
		entrustMowing(scene);
		expect(village.pupilsOf(worker)).toEqual([woman, fisher]);
		expect(village.pupilsOf(woman)).toEqual([]);
		village.teach(woman);
		expect(village.pupilsOf(worker)).toEqual([fisher]);
		village.teach(worker);
		expect(village.pupilsOf(worker), "they are watching something else").toEqual([]);
		worker.stopWatching();
		village.send(worker, woman);
		expect(village.pupilsOf(worker)).toEqual([]);
		entrustMowing({ ...scene, worker: fisher });
		expect(village.pupilsOf(fisher), "both are busy with each other").toEqual([]);
		pass(scene, 90, () => worker.condition === "working");
		expect(village.pupilsOf(fisher)).toEqual([worker, woman]);
	});

	it("is asked for in a talk, which says so when someone would give up their job", () => {
		const trio = startTrio();
		const { village, worker, woman, fisher } = trio;
		const talk = (one = worker) => talkWithWorker(trio, one);
		const words = wordsOf(YOUNG_MAN);
		expect(labels(talk())).toEqual([ASK.passOn, ASK.another, ASK.nothing]);
		const whom = choose(talk(), ASK.passOn);
		expect(whom).toMatchObject({ speaker: nameOf(YOUNG_MAN), lines: words.toWhom });
		expect(labels(whom)).toEqual(["村の娘", "漁師", ASK.giveUp]);
		expect(choose(whom, ASK.giveUp)).toBeNull();
		expect(worker.visiting).toBeNull();

		expect(choose(whom, "村の娘")).toMatchObject({ lines: words.setOut, choices: [] });
		expect(worker.visiting).toBe(woman);
		expect(talk().lines).toEqual([words.news.calling]);
		expect(labels(talk())).toEqual([ASK.giveUp, ASK.nothing]);
		pass(trio, 60, () => worker.condition === "telling");
		expect(talk().lines).toEqual([words.news.telling]);
		expect(talk(woman)).toEqual({
			speaker: nameOf(YOUNG_WOMAN),
			lines: [wordsOf(YOUNG_WOMAN).news.listening],
			choices: [],
		});
		const over = signsOf(village);
		for (const { id, condition } of [worker, woman]) {
			expect(over.find((sign) => sign.id === id)?.words, condition).not.toBe("");
		}
		pass(trio, 60, () => woman.condition === "working");
		expect(labels(choose(talk(), ASK.passOn))).toEqual(["村の娘(いまの仕事はやめる)", "漁師", ASK.giveUp]);

		choose(choose(talk(), ASK.passOn), "漁師");
		expect(choose(talk(), ASK.giveUp)).toBeNull();
		expect(worker.condition).toBe("working");
		expect(fisher.condition).toBe("strolling");
	});

	it("are people who stand in the village, can walk, and talk about work in their own words", () => {
		const said = new Set<string>();
		for (const id of TEACHABLE) {
			const npc = NPCS.find((one) => one.id === id);
			expect(npc?.wander, id).toBeGreaterThan(0);
			expect(STANDING_LOOKS).not.toContain(npc?.look);
			expect(CONVERSATIONS[id]?.lines.at(-1), "they let the hero know that they would help").toContain("やり方を見せ");
			const words = wordsOf(id);
			said.add(words.accepted[0] ?? "");
			expect(words.seen(2)[0]).toContain("2つ");
			expect(words.stopped({ why: "lacking", item: "grass" })).toContain("草が足りない");
			expect(saidBy(id, "learned")).toBe(`${nameOf(id)}「${words.learned}」`);
		}
		expect(said.size).toBe(TEACHABLE.length);
		expect(wordsOf("chief")).toBe(wordsOf(YOUNG_MAN));
		expect(nameOf("nobody")).toBe("");
	});
});

describe("people who work side by side", () => {
	it("do not stand in the same spot, and do not go for the same grass", () => {
		const trio = startTrio();
		const { village, worker, woman, fisher } = trio;
		for (const pupil of [woman, fisher]) {
			village.send(worker, pupil);
			pass(trio, 90, () => pupil.condition === "working");
		}
		const AHEAD = { down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] } as const;
		/** 刈っている人の、目の前のマス。 */
		const mown = () =>
			village.workers.flatMap(({ x, z, facing, labouring, current }) => {
				const [dx, dz] = AHEAD[facing];
				const { tx, tz } = tileAt(x + dx, z + dz);
				return labouring && current?.do === "reap" ? [`${tx},${tz}`] : [];
			});
		const standing = () => village.workers.filter(({ moving }) => !moving).map(({ x, z }) => `${x},${z}`);
		let most = 0;
		pass(trio, 300, () => {
			most = Math.max(most, mown().length);
			for (const spots of [mown(), standing()]) expect(new Set(spots).size).toBe(spots.length);
			return village.workers.every(({ condition }) => condition === "stopped" || condition === "done");
		});
		expect(most, "they did cut side by side").toBeGreaterThan(1);
		expect(village.stores.fill(YARD.id)).toEqual({ total: 12, room: 12 });
	});

	it("find a spot of their own in front of a full yard, and share one only when there is no other", () => {
		const grass = { grass: 5 };
		const task = { plan: "p1", marks: [{ step: 0, round: 0, otherwise: false }], done: 0 };
		const people = [YOUNG_MAN, YOUNG_WOMAN, FISHER, "child", "oldWoman", "innkeeper"];
		const scene = startVillage({
			buildings: [{ id: YARD.id, kind: "yard", place: null, level: 1, work: 0, items: { grass: 12 } }],
			plans: [{ id: "p1", steps: [{ do: "put", item: "grass", count: null, at: { building: YARD.id } }] }],
			residents: people.map((id) => ({
				...tileCenter(50, 23),
				id,
				facing: "down",
				home: null,
				skills: {},
				items: grass,
				task,
			})),
		});
		const { village, worker } = scene;
		const all = [worker, ...people.slice(1).map((id) => join(scene, id))];
		const spots = () => new Set(all.map(({ x, z }) => `${x},${z}`)).size;
		pass(scene, 30, () => all.every(({ condition }) => condition === "stopped"));
		expect(village.stopped).toEqual(all);
		expect(spots()).toBeGreaterThanOrEqual(3);
		expect(spots()).toBeLessThan(people.length);
	});
});

describe("villagers who are sent about at random", () => {
	it("never fail or hang, and nobody is left listening", () => {
		const valleys = [1, 2, 3].map((seed) => plantValley(seed));
		forEachSeed(30, (seed) => {
			const random = createRandom(seed);
			const farm = new Farm(pick(random, valleys) ?? VALLEY);
			const scene = startVillage({}, farm, seed % 2 === 0);
			join(scene, YOUNG_WOMAN);
			join(scene, FISHER);
			const { village } = scene;
			entrustMowing(scene, FIELD);
			for (let turn = 0; turn < 12; turn++) {
				const one = pick(random, village.workers);
				if (one === undefined) throw new Error("住民がいません。");
				const chance = random();
				const pupil = pick(random, village.pupilsOf(one));
				if (chance < 0.6 && pupil !== undefined) village.send(one, pupil);
				else if (chance < 0.7) one.turnBack();
				else if (chance < 0.8) entrustMowing({ ...scene, worker: one });
				else if (chance < 0.9) village.dawn();
				pass(scene, random() * 20);
				const listening = village.workers.filter(({ condition }) => condition === "listening");
				const telling = village.workers.filter(({ condition }) => condition === "telling");
				expect(telling.map(({ visiting }) => visiting)).toEqual(listening);
				const { plans, residents } = village.draw();
				expect(plans.map(({ id }) => id).toSorted()).toEqual(residents.map(({ id }) => `plan-${id}`).toSorted());
			}
			pass(scene, 120, () => village.workers.every(({ visiting }) => visiting === null));
			expect(village.workers.map(({ visiting }) => visiting)).toEqual([null, null, null]);
			expect(village.workers.map(({ condition }) => condition)).not.toContain("listening");
		});
	});
});
