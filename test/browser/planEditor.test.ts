import { describe, expect, it } from "vite-plus/test";
import type { Card } from "../../src/client/game/cards.ts";
import { EDIT_TEXT } from "../../src/client/game/content.ts";
import { COMPOST, YARD } from "../../src/client/game/map.ts";
import { PlanEdit } from "../../src/client/game/planEdit.ts";
import { PlanEditor } from "../../src/client/planEditor.ts";
import { byId, isVisible, usePage } from "./page.ts";

const reap: Card = { do: "reap", item: "grass", count: null, at: { tx: 46, tz: 23, width: 5, depth: 5 } };
const put: Card = { do: "put", item: "grass", count: null, at: { building: YARD.id } };
const take: Card = { do: "take", item: "grass", count: 10, at: { building: YARD.id } };
const pile: Card = { do: "put", item: "grass", count: null, at: { building: COMPOST.id } };

const rows = () => byId("plan-edit-rows", HTMLOListElement);
const texts = () => [...rows().children].map(({ textContent }) => textContent);
const focused = () => document.activeElement?.textContent;

/** 画面に見えているボタンを、書いてある文字(か、読み上げる名前)で探す。 */
function button(label: string, nth = 0): HTMLButtonElement {
	const all = [...byId("plan-edit", HTMLElement).querySelectorAll("button")];
	const found = all.filter((one) => one.checkVisibility() && (one.textContent === label || one.ariaLabel === label))[
		nth
	];
	if (found === undefined) throw new Error(`「${label}」のボタンがありません。`);
	return found;
}
const press = (label: string, nth = 0) => {
	button(label, nth).click();
};

function open(cards: readonly Card[], { limit = 12, past = [] as (readonly Card[])[] } = {}) {
	const editor = new PlanEditor();
	const edit = new PlanEdit(cards, limit, past);
	const answers: boolean[] = [];
	editor.open("若者の段取り", edit, (keep) => {
		answers.push(keep);
	});
	return { editor, edit, answers };
}

describe("putting the cards of a plan right", () => {
	usePage();

	it("shows whose plan it is, how many cards there are, and makes room for them", () => {
		expect(isVisible("plan-edit")).toBe(false);
		const { editor } = open([reap, put]);
		expect(editor.isOpen).toBe(true);
		expect(isVisible("plan-edit")).toBe(true);
		expect(byId("plan-edit-title", HTMLElement).textContent).toBe("若者の段取り");
		expect(byId("plan-edit-size", HTMLElement).textContent).toBe("2 / 12枚");
		expect(byId("plan-edit-hint", HTMLElement).textContent).toBe(EDIT_TEXT.hint.pick);
		expect(texts()).toEqual(["刈る 草・荒れ地", "置く 草・置き場"]);
		for (const id of ["tools", "purse", "bottombar"]) expect(isVisible(id), id).toBe(false);
	});

	it("turns what was shown into a round by pressing", () => {
		const { editor, edit, answers } = open([reap, put, take, pile]);
		press(EDIT_TEXT.add.repeat);
		expect(button(EDIT_TEXT.add.repeat).ariaPressed).toBe("true");
		press(EDIT_TEXT.put);
		expect(button(EDIT_TEXT.add.repeat).ariaPressed).toBe("false");
		press(EDIT_TEXT.add.if);
		press(EDIT_TEXT.put, 3);
		expect(texts()).toEqual([
			"ずっと くり返す",
			"刈る 草・荒れ地",
			"置く 草・置き場",
			"置き場の草が 10 たまったら",
			"取る 草 10・置き場",
			"置く 草・肥やしの山",
		]);
		// 中に入った札は、右へずれる。
		const lefts = [...rows().querySelectorAll("button")].map((one) => one.getBoundingClientRect().left);
		expect(new Set(lefts).size).toBe(3);
		expect(lefts[0]).toBeLessThan(lefts[1] ?? 0);
		expect(lefts[3]).toBeLessThan(lefts[4] ?? 0);
		press(EDIT_TEXT.keep);
		expect(answers).toEqual([true]);
		expect(edit.size).toBe(6);
		expect(editor.isOpen).toBe(false);
		expect(isVisible("plan-edit")).toBe(false);
		expect(isVisible("tools")).toBe(true);
	});

	it("offers for the card in hand what can be changed about it, and nothing else", () => {
		open([reap, { do: "repeat", times: null, steps: [put] }]);
		expect(isVisible("plan-edit-card")).toBe(false);
		press("ずっと くり返す");
		expect(isVisible("plan-edit-new")).toBe(false);
		expect(button("ずっと くり返す").ariaPressed).toBe("true");
		expect(button(EDIT_TEXT.less).disabled).toBe(true);
		expect(isVisible("plan-edit-question")).toBe(false);
		expect(isVisible("plan-edit-place")).toBe(false);
		press(EDIT_TEXT.more);
		press(EDIT_TEXT.more);
		expect(byId("plan-edit-amount", HTMLElement).textContent).toBe("3回");
		press(EDIT_TEXT.less);
		expect(button("2回 くり返す").ariaPressed).toBe("true");
		press(EDIT_TEXT.remove);
		expect(texts()).toEqual(["刈る 草・荒れ地", "置く 草・置き場"]);
		expect(isVisible("plan-edit-new")).toBe(true);
	});

	it("changes what an if asks, and about which store", () => {
		const when = { is: "atLeast", building: YARD.id, item: "grass", count: 10 } as const;
		open([{ do: "if", when, steps: [take], otherwise: [] }]);
		press("置き場の草が 10 たまったら");
		press(EDIT_TEXT.question);
		press(EDIT_TEXT.question);
		expect(texts()[0]).toBe("置き場がいっぱいなら");
		for (const id of ["less", "amount", "more"]) expect(isVisible(`plan-edit-${id}`), id).toBe(false);
		press(EDIT_TEXT.place);
		expect(texts()[0]).toBe("肥やしの山の草が 10 たまったら");
	});

	it("goes back one step at a time, and lets go of nothing that holds no card", () => {
		open([reap], { past: [[put]] });
		press("刈る 草・荒れ地");
		press(EDIT_TEXT.remove);
		expect(texts()).toEqual([]);
		expect(button(EDIT_TEXT.keep).disabled).toBe(true);
		press(EDIT_TEXT.undo);
		expect(texts()).toEqual(["刈る 草・荒れ地"]);
		expect(button(EDIT_TEXT.keep).disabled).toBe(false);
		press(EDIT_TEXT.undo);
		expect(texts()).toEqual(["置く 草・置き場"]);
		expect(button(EDIT_TEXT.undo).disabled).toBe(true);
	});

	it("can be left without a change, with the button or with Escape", () => {
		const first = open([reap]);
		press(EDIT_TEXT.cancel);
		expect(first.answers).toEqual([false]);
		const second = open([reap]);
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
		expect(second.editor.isOpen).toBe(true);
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		expect(second.answers).toEqual([false]);
	});

	it("can be done with the arrow keys and Space alone", () => {
		const { editor } = open([reap, put]);
		expect(focused()).toBe("刈る 草・荒れ地");
		editor.moveFocus(0, 1);
		expect(focused()).toBe("置く 草・置き場");
		editor.moveFocus(0, 1);
		expect(focused(), "round to the first again").toBe("刈る 草・荒れ地");
		editor.moveFocus(0, -1);
		editor.pressFocused();
		expect(button("置く 草・置き場").ariaPressed).toBe("true");
		expect(focused(), "the card in hand keeps the focus").toBe("置く 草・置き場");
		editor.moveFocus(0, -1);
		editor.moveFocus(0, -1);
		expect(focused()).toBe(EDIT_TEXT.put);
		editor.pressFocused();
		expect(texts()).toEqual(["置く 草・置き場", "刈る 草・荒れ地"]);
		expect(focused()).toBe("置く 草・置き場");

		// 左右は道具のボタン。押せないボタンは飛ばす。
		editor.moveFocus(1, 0);
		expect(focused()).toBe(EDIT_TEXT.add.repeat);
		editor.moveFocus(-1, 0);
		expect(focused()).toBe(EDIT_TEXT.keep);
		editor.pressFocused();
		expect(editor.isOpen).toBe(false);
	});

	it("does not lose the keyboard when the button under it is gone", () => {
		const { editor } = open([reap, put]);
		editor.pressFocused();
		for (let step = 0; step < 10 && focused() !== EDIT_TEXT.remove; step++) editor.moveFocus(1, 0);
		editor.pressFocused();
		expect(texts()).toEqual(["置く 草・置き場"]);
		expect(focused(), "the card that has taken its place").toBe("置く 草・置き場");
		editor.pressFocused();
		expect(button("置く 草・置き場").ariaPressed).toBe("true");
	});

	it("keeps the card in hand in its place on the screen when the places for it appear around it", () => {
		byId("ui", HTMLElement).style.height = "360px";
		byId("plan-edit", HTMLElement).style.height = "340px";
		const many: Card[] = Array.from({ length: 12 }, (_, index) => ({ do: "repeat", times: index + 2, steps: [] }));
		open(many);
		expect(rows().scrollHeight).toBeGreaterThan(rows().clientHeight);
		button("9回 くり返す").scrollIntoView({ block: "center" });
		const before = button("9回 くり返す").getBoundingClientRect().top;
		press("9回 くり返す");
		expect(Math.abs(button("9回 くり返す").getBoundingClientRect().top - before)).toBeLessThan(2);
		press("9回 くり返す");
		expect(Math.abs(button("9回 くり返す").getBoundingClientRect().top - before)).toBeLessThan(2);
	});
});
