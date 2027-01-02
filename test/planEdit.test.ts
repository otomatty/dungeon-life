import { describe, expect, it } from "vite-plus/test";
import { sizeOf, worksIn, type Card } from "../src/client/game/cards.ts";
import { EDIT_TEXT } from "../src/client/game/content.ts";
import { COMPOST, YARD } from "../src/client/game/map.ts";
import { newGame } from "../src/client/game/newGame.ts";
import { PlanEdit } from "../src/client/game/planEdit.ts";
import { createRandom } from "../src/client/game/random.ts";
import { parseSaveData } from "../src/shared/save.ts";
import { forEachSeed } from "./seeds.ts";

const LIMIT = 12;
const reap: Card = { do: "reap", item: "grass", count: null, at: { tx: 46, tz: 23, width: 5, depth: 5 } };
const put: Card = { do: "put", item: "grass", count: null, at: { building: YARD.id } };
const take: Card = { do: "take", item: "grass", count: 10, at: { building: YARD.id } };
const pile: Card = { do: "put", item: "grass", count: null, at: { building: COMPOST.id } };
/** 見せて覚えたままの、4 枚の札。 */
const SHOWN = [reap, put, take, pile];

/** 画面に出る行。中に入る札は字下げし、手に持った札には * を付ける。 */
const lines = (edit: PlanEdit) =>
	edit.rows.map(({ text, depth, picked }) => `${"  ".repeat(depth)}${picked ? "*" : ""}${text}`);

/** `text` と書かれた行を押す。同じ行がいくつもあるときは、上から `nth` 番目。 */
function press(edit: PlanEdit, text: string, nth = 0) {
	const row = edit.rows.filter((one) => one.text.startsWith(text))[nth];
	if (row === undefined) throw new Error(`「${text}」の行がありません。\n${lines(edit).join("\n")}`);
	edit.press(row.key);
}

const amount = (edit: PlanEdit) => edit.tools?.amount;

describe("adding cards", () => {
	it("turns what was shown into a round with a question in it, with two presses for each card", () => {
		const edit = new PlanEdit(SHOWN, LIMIT);
		expect(edit.hint).toBe(EDIT_TEXT.hint.pick);
		edit.add("repeat");
		expect(edit.adding).toBe("repeat");
		expect(edit.hint).toBe(EDIT_TEXT.hint.placeNew);
		press(edit, "ここへ");
		expect(edit.adding).toBeNull();
		edit.add("if");
		press(edit, "ここへ", 3);
		expect(lines(edit)).toEqual([
			"ずっと くり返す",
			"  刈る 草・荒れ地",
			"  置く 草・置き場",
			"  置き場の草が 10 たまったら",
			"    取る 草 10・置き場",
			"    置く 草・肥やしの山",
		]);
		expect(edit.rows.map(({ look }) => look)).toEqual(["repeat", "work", "work", "if", "work", "work"]);
		expect(edit.rows.map(({ fresh }) => fresh)).toEqual([false, false, false, true, false, false]);
		expect(edit.size).toBe(6);
		expect(edit.changed).toBe(true);
	});

	it("can be thought better of", () => {
		const edit = new PlanEdit(SHOWN, LIMIT);
		edit.add("repeat");
		edit.add("if");
		expect(edit.adding).toBe("if");
		edit.add("if");
		expect(edit.adding).toBeNull();
		expect(edit.rows.every(({ kind }) => kind === "card")).toBe(true);
		expect(edit.changed).toBe(false);
	});

	it("leaves a card that holds nothing when there is nothing below it", () => {
		const edit = new PlanEdit([reap], LIMIT);
		edit.add("repeat");
		press(edit, "ここへ", 1);
		expect(lines(edit)).toEqual(["刈る 草・荒れ地", "ずっと くり返す", `  ${EDIT_TEXT.empty}`]);
		// 空の札の中にも置ける。
		press(edit, "刈る");
		expect(lines(edit)).toEqual(["*刈る 草・荒れ地", "ずっと くり返す", "  ここへ", "ここへ"]);
		press(edit, "ここへ");
		expect(lines(edit)).toEqual(["ずっと くり返す", "  刈る 草・荒れ地"]);
	});

	it("ends when there are as many cards as someone can keep in mind", () => {
		const edit = new PlanEdit(SHOWN, 5);
		edit.add("repeat");
		press(edit, "ここへ");
		expect(edit.canAdd).toBe(false);
		expect(edit.hint).toBe(EDIT_TEXT.hint.full(5));
		edit.add("if");
		expect(edit.adding).toBeNull();
	});

	it("never puts more than two cards around another", () => {
		const edit = new PlanEdit([reap], LIMIT);
		for (let depth = 0; depth < 2; depth++) {
			edit.add("repeat");
			press(edit, "ここへ");
		}
		edit.add("if");
		// 3 段目の刈る札は、もう包めない。その下には何も続かないが、中身を入れる段が残っていない。
		expect(lines(edit)).toEqual(["ずっと くり返す", "  ずっと くり返す", "    刈る 草・荒れ地", "  ここへ", "ここへ"]);
	});
});

describe("moving cards", () => {
	it("takes two presses: on the card, and on where it goes", () => {
		const edit = new PlanEdit(SHOWN, LIMIT);
		press(edit, "置く 草・肥やしの山");
		expect(edit.hint).toBe(EDIT_TEXT.hint.place);
		// いまの場所のすぐ上と下は、動かしても変わらないので出さない。
		expect(lines(edit)).toEqual([
			"ここへ",
			"刈る 草・荒れ地",
			"ここへ",
			"置く 草・置き場",
			"ここへ",
			"取る 草 10・置き場",
			"*置く 草・肥やしの山",
		]);
		press(edit, "ここへ");
		expect(edit.cards).toEqual([pile, reap, put, take]);
		expect(edit.rows[0]?.fresh).toBe(true);
	});

	it("puts the card back when it is pressed again, and takes up another when that is pressed", () => {
		const edit = new PlanEdit(SHOWN, LIMIT);
		press(edit, "刈る");
		press(edit, "取る");
		expect(edit.rows.find(({ picked }) => picked)?.text).toBe("取る 草 10・置き場");
		press(edit, "取る");
		expect(edit.rows.some(({ picked }) => picked)).toBe(false);
		expect(edit.changed).toBe(false);
	});

	it("moves a card with all that stands inside of it, but never into itself", () => {
		const edit = new PlanEdit([{ do: "repeat", times: 3, steps: [reap, put] }, take, pile], LIMIT);
		press(edit, "3回");
		expect(lines(edit)).toEqual([
			"*3回 くり返す",
			"  刈る 草・荒れ地",
			"  置く 草・置き場",
			"取る 草 10・置き場",
			"ここへ",
			"置く 草・肥やしの山",
			"ここへ",
		]);
		press(edit, "ここへ", 1);
		expect(edit.cards).toEqual([take, pile, { do: "repeat", times: 3, steps: [reap, put] }]);
	});

	it("moves a card into what an if does otherwise, and out of it again", () => {
		const question = { is: "full", building: YARD.id } as const;
		const edit = new PlanEdit([{ do: "if", when: question, steps: [take], otherwise: [] }, reap], LIMIT);
		press(edit, "刈る");
		expect(lines(edit)).toEqual([
			"ここへ",
			"置き場がいっぱいなら",
			"  ここへ",
			"  取る 草 10・置き場",
			"  ここへ",
			`  ${EDIT_TEXT.putOtherwise}`,
			"*刈る 草・荒れ地",
		]);
		press(edit, EDIT_TEXT.putOtherwise);
		expect(lines(edit)).toEqual([
			"置き場がいっぱいなら",
			"  取る 草 10・置き場",
			"そうでなければ",
			"  刈る 草・荒れ地",
		]);
		press(edit, "刈る");
		press(edit, "ここへ", 3);
		expect(edit.cards).toEqual([{ do: "if", when: question, steps: [take], otherwise: [] }, reap]);
	});

	it("says so when there is no room for what is in hand", () => {
		const deep: Card = { do: "repeat", times: 2, steps: [{ do: "repeat", times: 3, steps: [reap] }] };
		const edit = new PlanEdit([deep], LIMIT);
		press(edit, "2回");
		expect(edit.hint).toBe(EDIT_TEXT.hint.nowhere(3));
	});

	it("does not mind a line that is not there, or is only to be read", () => {
		const edit = new PlanEdit([{ do: "repeat", times: 2, steps: [] }], LIMIT);
		edit.press("nowhere");
		press(edit, EDIT_TEXT.empty);
		expect(edit.tools).toBeNull();
		expect(edit.changed).toBe(false);
	});
});

describe("changing a card", () => {
	it("counts how often: for ever, or twice and more", () => {
		const edit = new PlanEdit([{ do: "repeat", times: null, steps: [reap] }], LIMIT);
		expect(edit.tools).toBeNull();
		press(edit, "ずっと");
		expect(edit.tools).toEqual({
			amount: { text: "ずっと", less: false, more: true },
			question: false,
			place: false,
		});
		edit.changeAmount(1);
		expect(edit.cards[0]).toMatchObject({ times: 2 });
		edit.changeAmount(1);
		expect(amount(edit)).toEqual({ text: "3回", less: true, more: true });
		for (const _ of [1, 2, 3]) edit.changeAmount(-1);
		expect(edit.cards[0]).toMatchObject({ times: null });
	});

	it("counts how much is fetched, up to what someone can carry", () => {
		const edit = new PlanEdit([take, { ...take, count: null }, reap, put], LIMIT);
		press(edit, "取る 草 10");
		expect(amount(edit)).toEqual({ text: "10", less: true, more: false });
		edit.changeAmount(1);
		expect(edit.changed).toBe(false);
		edit.changeAmount(-1);
		expect(edit.cards[0]).toMatchObject({ count: 9 });
		press(edit, "取る 草・置き場");
		expect(amount(edit)?.text, "as much as they can carry").toBe("10");
		press(edit, "刈る");
		expect(amount(edit)).toEqual({ text: "あるだけ", less: false, more: true });
		edit.changeAmount(1);
		expect(edit.rows.find(({ picked }) => picked)?.text).toBe("刈る 草 1・荒れ地");
		press(edit, "置く");
		edit.changeAmount(1);
		edit.changeAmount(-1);
		expect(edit.cards[3]).toEqual(put);
	});

	it("asks for more or less, never more than there is room for", () => {
		const edit = new PlanEdit([], LIMIT);
		edit.add("if");
		press(edit, "ここへ");
		press(edit, "置き場の草が 10");
		for (const _ of [1, 2, 3]) edit.changeAmount(1);
		expect(amount(edit)).toEqual({ text: "12", less: true, more: false });
		const question = () => edit.rows.find(({ picked }) => picked)?.text;
		edit.changeQuestion();
		expect(question()).toBe("置き場の草が 12 より少なければ");
		edit.changeQuestion();
		expect(question()).toBe("置き場がいっぱいなら");
		expect(edit.tools).toEqual({ amount: null, question: true, place: true });
		edit.changeAmount(1);
		expect(question()).toBe("置き場がいっぱいなら");
		// 肥やしの山は、いっぱいにならない。
		edit.changePlace();
		expect(question()).toBe("肥やしの山の草が 10 たまったら");
		for (const _ of [1, 2, 3, 4, 5]) edit.changeAmount(1);
		edit.changeQuestion();
		edit.changeQuestion();
		expect(question()).toBe("肥やしの山の草が 15 たまったら");
		edit.changePlace();
		expect(question()).toBe("置き場の草が 12 たまったら");
		edit.changeQuestion();
		edit.changeQuestion();
		edit.changeQuestion();
		expect(question()).toBe("置き場の草が 10 たまったら");
	});

	it("only concerns the card in hand", () => {
		const edit = new PlanEdit(SHOWN, LIMIT);
		for (const change of ["changeQuestion", "changePlace", "remove", "undo"] as const) edit[change]();
		edit.changeAmount(1);
		press(edit, "刈る");
		edit.changeQuestion();
		edit.changePlace();
		expect(edit.cards).toEqual(SHOWN);
		expect(edit.canUndo).toBe(false);
	});

	it("takes a card out, and leaves what stood inside of it", () => {
		const question = { is: "full", building: YARD.id } as const;
		const edit = new PlanEdit(
			[{ do: "repeat", times: null, steps: [reap, { do: "if", when: question, steps: [take], otherwise: [put] }] }],
			LIMIT,
		);
		press(edit, "置き場がいっぱいなら");
		edit.remove();
		expect(edit.cards).toEqual([{ do: "repeat", times: null, steps: [reap, take, put] }]);
		press(edit, "ずっと");
		edit.remove();
		press(edit, "取る");
		edit.remove();
		expect(edit.cards).toEqual([reap, put]);
		expect(edit.tools).toBeNull();
	});
});

describe("going back", () => {
	it("undoes one change after the other, and then what the plan was before it was last put right", () => {
		const edit = new PlanEdit([reap, put], LIMIT, [[reap]]);
		expect(edit.canUndo).toBe(true);
		press(edit, "置く");
		press(edit, "ここへ");
		edit.add("repeat");
		press(edit, "ここへ");
		edit.undo();
		expect(edit.cards).toEqual([put, reap]);
		edit.undo();
		expect(edit.cards).toEqual([reap, put]);
		expect(edit.changed).toBe(false);
		edit.undo();
		expect(edit.cards).toEqual([reap]);
		expect(edit.changed).toBe(true);
		expect(edit.canUndo).toBe(false);
	});
});

describe("whatever is pressed", () => {
	/** 中に入った札の深さ。並びそのものを 1 段目と数える。 */
	const levels = (cards: readonly Card[]): number =>
		1 +
		Math.max(
			0,
			...cards.map((card) => {
				if (card.do === "repeat") return levels(card.steps);
				return card.do === "if" ? Math.max(levels(card.steps), levels(card.otherwise)) : 0;
			}),
		);

	it("loses no work, keeps to the limits, and can be undone to where it began", () => {
		forEachSeed(60, (seed) => {
			const random = createRandom(seed);
			const edit = new PlanEdit(SHOWN, 8);
			const pick = <T>(all: readonly T[]) => all[Math.floor(random() * all.length)];
			for (let turn = 0; turn < 60; turn++) {
				const row = pick(edit.rows);
				const roll = random();
				if (roll < 0.7 && row !== undefined) edit.press(row.key);
				else if (roll < 0.9) edit.add(random() < 0.5 ? "repeat" : "if");
				else if (edit.tools?.question === true) edit.changeQuestion();
				else if (edit.rows.some(({ picked, look }) => picked && look !== "work")) edit.remove();
				expect(worksIn(edit.cards)).toHaveLength(SHOWN.length);
				expect(new Set(worksIn(edit.cards).map((card) => JSON.stringify(card))).size).toBe(SHOWN.length);
				expect(sizeOf(edit.cards)).toBeLessThanOrEqual(8);
				expect(levels(edit.cards)).toBeLessThanOrEqual(3);
				expect(new Set(edit.rows.map(({ key }) => key)).size, "every line has a key of its own").toBe(edit.rows.length);
			}
			const game = newGame(seed);
			const plans = [{ id: "p1", steps: edit.cards }];
			const read = parseSaveData(JSON.parse(JSON.stringify({ ...game, village: { ...game.village, plans } })));
			expect(read?.village.plans, "a save can hold it").toEqual(plans);
			while (edit.canUndo) edit.undo();
			expect(edit.cards).toEqual(SHOWN);
		});
	});
});
