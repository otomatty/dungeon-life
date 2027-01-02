import { describe, expect, it } from "vitest";
import { CONVERSATIONS } from "../src/client/game/content.ts";
import { COMPOST, heightAt, tileCenter, YARD } from "../src/client/game/map.ts";
import { landToShow, nearestTo, nextToLookAt, planToShow, signsOf, spread } from "../src/client/game/signs.ts";
import type { Step } from "../src/shared/plan.ts";
import { ASIDE, entrustMowing, FIELD, pass, startVillage, YOUNG_MAN } from "./work.ts";

describe("what hangs over the village", () => {
	it("is how full the yard is, and nothing over someone who has nothing to say", () => {
		const before = signsOf(startVillage().village);
		expect(
			before.map(({ id }) => id),
			"nobody uses the old pen yet",
		).toEqual([YARD.id]);
		const { village } = startVillage({}, undefined, true);
		const signs = signsOf(village);
		expect(signs.map(({ id }) => id)).toEqual([YARD.id, COMPOST.id]);
		const { x, z } = tileCenter(YARD.tx, YARD.tz);
		expect(signs[0]).toMatchObject({
			id: YARD.id,
			words: "",
			goods: { icon: "grass", count: "0 / 12" },
			full: false,
			x,
			z,
		});
		expect(signs[0]?.y).toBeGreaterThan(heightAt(x, z));
		// 肥やしの山には上限がないので、数だけを出す。
		village.stores.put(COMPOST.id, "grass", 30, { grass: 30 });
		expect(signsOf(village)[1]).toMatchObject({ goods: { icon: "grass", count: "30" }, full: false });
	});

	it("tells what someone carries while they work, and why they stand still once they cannot go on", () => {
		const scene = startVillage();
		const { village, worker } = scene;
		entrustMowing(scene);
		const own = () => signsOf(village).find(({ id }) => id === YOUNG_MAN);
		pass(scene, 120, () => (worker.items["grass"] ?? 0) === 3);
		expect(own()).toMatchObject({ words: "", goods: { count: "3" }, x: worker.x, z: worker.z });

		// 初日に運べるのは 10 まで。次の朝の分で、置き場がいっぱいになる。
		pass(scene, 300, () => worker.condition === "done");
		village.dawn();
		pass(scene, 300, () => worker.stop !== null);
		expect(worker.stop).toEqual({ why: "full", building: YARD.id });
		expect(own()).toMatchObject({ words: "置き場がいっぱいで、置けないよ", full: false });
		expect(signsOf(village)[0]).toMatchObject({ goods: { count: "12 / 12" }, full: true });
	});
});

/** 画面に出す札。幅 40、高さ 20。 */
const tag = (x: number, y: number) => ({ x, y, width: 40, height: 20 });

describe("tags that would hang over each other", () => {
	it("stay where they are as long as they are clear of each other", () => {
		expect(spread([])).toEqual([]);
		expect(spread([tag(100, 100), tag(140, 100), tag(100, 80), tag(100, 120)])).toEqual([100, 100, 80, 120]);
	});

	it("go up until all of them can be read, the first of them last", () => {
		expect(spread([tag(100, 100), tag(120, 105)])).toEqual([100, 80]);
		// 1 つを避けた先にもあれば、その上まで上がる。
		expect(spread([tag(100, 100), tag(130, 78), tag(115, 110)])).toEqual([100, 78, 58]);
		const many = spread(Array.from({ length: 6 }, (_, index) => tag(100 + index, 100)));
		expect(many).toEqual([100, 80, 60, 40, 20, 0]);
	});
});

describe("the cards that are shown", () => {
	const name = CONVERSATIONS[YOUNG_MAN]?.speaker ?? "";

	it("are those of whoever is watching, even before there are any", () => {
		const { village, worker } = startVillage();
		expect(planToShow(village, null)).toBeNull();
		expect(planToShow(village, worker), "nothing to show yet").toBeNull();
		village.teach(worker);
		expect(planToShow(village, null)).toEqual({ title: `${name}が見ている`, note: "0 / 6", rows: [], current: null });
		village.show({ do: "reap", item: "grass", at: FIELD });
		expect(planToShow(village, worker)).toMatchObject({
			note: "1 / 6",
			rows: [{ text: "刈る 草・荒れ地", depth: 0 }],
		});
	});

	it("are those of someone at work only while the hero talks with them", () => {
		const scene = startVillage();
		entrustMowing(scene);
		pass(scene, 1);
		expect(planToShow(scene.village, null)).toBeNull();
		expect(planToShow(scene.village, scene.worker)).toEqual({
			title: `${name}の段取り`,
			note: "",
			rows: [
				{ text: "刈る 草・荒れ地", depth: 0 },
				{ text: "置く 草・置き場", depth: 0 },
			],
			current: 0,
		});
	});

	it("are set in when they stand inside of another, and tell what that does with them", () => {
		const [yard, compost] = [{ building: YARD.id }, { building: COMPOST.id }];
		const carry: Step = { do: "put", item: "grass", count: null, at: compost };
		const steps: Step[] = [
			{
				do: "repeat",
				times: null,
				steps: [
					{
						do: "if",
						when: { is: "atLeast", ...yard, item: "grass", count: 10 },
						steps: [{ do: "take", item: "grass", count: 10, at: yard }, carry],
						otherwise: [{ do: "repeat", times: 3, steps: [] }],
					},
				],
			},
			{ do: "if", when: { is: "full", ...yard }, steps: [], otherwise: [] },
			{ do: "if", when: { is: "below", building: "b1", item: "grass", count: 5 }, steps: [carry], otherwise: [] },
		];
		const { village, worker } = startVillage({
			buildings: [{ id: YARD.id, kind: "yard", place: null, level: 1, work: 0, items: { grass: 12 } }],
			plans: [{ id: "p1", steps }],
			residents: [
				{
					id: YOUNG_MAN,
					...tileCenter(48, 23),
					facing: "down",
					home: null,
					skills: {},
					items: {},
					task: { plan: "p1", marks: [0, 0, 1].map((step) => ({ step, round: 0, otherwise: false })), done: 0 },
				},
			],
		});
		const plan = planToShow(village, worker);
		expect(plan?.rows.map(({ text, depth }) => `${"　".repeat(depth)}${text}`)).toEqual([
			"ずっと くり返す",
			"　置き場の草が 10 たまったら",
			"　　取る 草 10・置き場",
			"　　置く 草・肥やしの山",
			"　そうでなければ",
			"　　3回 くり返す",
			"置き場がいっぱいなら",
			"建物の草が 5 より少なければ",
			"　置く 草・肥やしの山",
		]);
		expect(plan?.current).toBe(3);
	});
});

describe("the land that is framed", () => {
	it("is what they have been shown, as far as there is something to cut", () => {
		const { farm, village, worker } = startVillage();
		expect(landToShow(village, farm)).toEqual([]);
		village.teach(worker);
		village.show({ do: "put", item: "grass", count: null, building: YARD.id });
		expect(landToShow(village, farm)).toEqual([]);
		village.show({ do: "reap", item: "grass", at: FIELD });
		const land = landToShow(village, farm);
		expect(land).toContainEqual(FIELD);
		for (const { tx, tz } of land) expect(farm.jobAt(tx, tz)).toBe("cut");
		farm.work(FIELD.tx, FIELD.tz);
		expect(landToShow(village, farm)).toHaveLength(land.length - 1);
		// 任せたあとは、枠を出さない。
		village.entrust(worker);
		expect(landToShow(village, farm)).toEqual([]);
	});
});

describe("whom to look at", () => {
	it("goes through those who have stopped, and then back to the hero", () => {
		const first = startVillage().worker;
		const second = startVillage().worker;
		expect(nextToLookAt([], null)).toBeNull();
		expect(nextToLookAt([first, second], null)).toBe(first);
		expect(nextToLookAt([first, second], first)).toBe(second);
		expect(nextToLookAt([first, second], second)).toBeNull();
		// 見ているあいだに、また働き始めた。
		expect(nextToLookAt([second], first)).toBeNull();
	});
});

/** 主人公から見た位置。 */
const at = (dx: number, dz: number) => ({ x: ASIDE.x + dx, z: ASIDE.z + dz });

describe("what the hero can reach", () => {
	const hero = { ...ASIDE, facing: "up" } as const;

	it("is what they look at, even when someone stands nearer behind them", () => {
		const [store, follower] = [at(0.1, -1.2), at(0, 0.6)];
		expect(nearestTo([follower, store], hero, 1.5)).toBe(store);
		expect(nearestTo([store, follower], { ...hero, facing: "down" }, 1.5)).toBe(follower);
	});

	it("is the nearest of the others when they look at nothing, and nothing beyond their reach", () => {
		const [near, far] = [at(0.9, 0), at(-1.2, 0)];
		expect(nearestTo([far, near], hero, 1.5)).toBe(near);
		expect(nearestTo([at(0, -1.5)], hero, 1.5)).toBeNull();
	});
});
