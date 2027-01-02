// Putting the cards of a plan right: what the player has in hand, where it can go, and what can be
// changed about it (docs/plan.md). How it looks is up to planEditor.ts.
// This module has no rendering dependencies, so it can be unit-tested.

import type { Question } from "../../shared/plan.ts";
import { CARRY, sizeOf, type Card } from "./cards.ts";
import { describeAmount, describeCard, EDIT_TEXT, OTHERWISE } from "./content.ts";
import { STORES, YARD } from "./map.ts";
import { roomOf } from "./stores.ts";

/** How deep lists may stand inside one another, the plan itself being the first. */
const MAX_LEVELS = 3;
/** The most a card can count to. */
const MAX_AMOUNT = 99;
/** What a new question begins with: as much as someone can carry away at once. */
const FIRST_AMOUNT = CARRY;

/** The cards that can be added here. Work is only added by showing it. */
export type Addition = "repeat" | "if";

/** Into which card a list lies, and whether it is what an `if` does otherwise. */
interface Turn {
	step: number;
	otherwise: boolean;
}

/** One line of the plan while it is being put right. */
export interface EditRow {
	/** Tells the lines apart until something is changed. */
	key: string;
	/** "slot": what is in hand can be put here. "note": only to be read. */
	kind: "card" | "slot" | "note";
	look: "work" | Addition | null;
	text: string;
	/** Inside of how many cards it stands. */
	depth: number;
	/** True for the card in hand. */
	picked: boolean;
	/** True for the card that has just been put down. */
	fresh: boolean;
}

/** A line, with the card that stands there, or the place in a list that it is for. */
interface Line extends EditRow {
	card: Card | null;
	inside: readonly Turn[];
	index: number;
}

/** What can be changed about the card in hand. */
export interface EditTools {
	/** How often or how much, or null when the card does not say. */
	amount: { text: string; less: boolean; more: boolean } | null;
	question: boolean;
	place: boolean;
}

type Cards = readonly Card[];

/** How many lists stand inside one another in a card. */
function nestingOf(card: Card): number {
	if (card.do !== "repeat" && card.do !== "if") return 0;
	const inside = card.do === "if" ? [...card.steps, ...card.otherwise] : card.steps;
	return 1 + Math.max(0, ...inside.map((one) => nestingOf(one)));
}

/** The plan with something else in place of a card: nothing, one card, or several. Cards it does not concern stay the same objects. */
function replaced(cards: Cards, target: Card, by: Cards): Cards {
	const changed = cards.flatMap((card): Cards => {
		if (card === target) return by;
		if (card.do !== "repeat" && card.do !== "if") return [card];
		const steps = replaced(card.steps, target, by);
		if (steps !== card.steps) return [{ ...card, steps }];
		if (card.do === "repeat") return [card];
		const otherwise = replaced(card.otherwise, target, by);
		return [otherwise === card.otherwise ? card : { ...card, otherwise }];
	});
	return changed.length === cards.length && changed.every((card, index) => card === cards[index]) ? cards : changed;
}

/** The plan with a change to one of its lists. */
function withList(cards: Cards, [turn, ...further]: readonly Turn[], change: (list: Cards) => Cards): Cards {
	if (turn === undefined) return change(cards);
	return cards.map((card, index) => {
		if (index !== turn.step || (card.do !== "repeat" && card.do !== "if")) return card;
		if (card.do === "if" && turn.otherwise) return { ...card, otherwise: withList(card.otherwise, further, change) };
		return { ...card, steps: withList(card.steps, further, change) };
	});
}

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);

/** What the number of a card can be, from the least. Null stands for "for ever", or for "as much as there is". */
function amountsOf(card: Card): readonly (number | null)[] {
	if (card.do === "repeat") return [null, ...range(2, MAX_AMOUNT)];
	if (card.do === "if") {
		return card.when.is === "full" ? [] : range(1, Math.min(MAX_AMOUNT, roomOf(card.when.building)));
	}
	return card.do === "take" ? range(1, CARRY) : [null, ...range(1, CARRY)];
}

function amountOf(card: Card): number | null {
	if (card.do === "repeat") return card.times;
	if (card.do === "if") return card.when.is === "full" ? null : card.when.count;
	// Whoever is to take all there is takes as much as they can carry.
	return card.do === "take" ? (card.count ?? CARRY) : card.count;
}

function withAmount(card: Card, amount: number | null): Card {
	if (card.do === "repeat") return { ...card, times: amount };
	if (card.do !== "if") return { ...card, count: amount };
	return card.when.is === "full" || amount === null ? card : { ...card, when: { ...card.when, count: amount } };
}

/** Where the number of a card stands among those it can be. */
function rankOf(card: Card, amounts: readonly (number | null)[]): number {
	const amount = amountOf(card);
	if (amount === null) return amounts.indexOf(null);
	return Math.max(
		0,
		amounts.findLastIndex((one) => one !== null && one <= amount),
	);
}

/** A question of another kind, or about another store, as far as it makes sense there. */
function ask(is: Question["is"], building: string, count: number): Question {
	const room = roomOf(building);
	if (is === "full" && Number.isFinite(room)) return { is, building };
	return { is: is === "full" ? "atLeast" : is, building, item: "grass", count: Math.min(count, room) };
}

/** The one after this, and after the last of them the first. */
function after<T>(all: readonly T[], one: T): T {
	return all[(all.indexOf(one) + 1) % all.length] ?? one;
}

export class PlanEdit {
	private plan: Cards;
	private readonly past: Cards[];
	private readonly before: string;
	/** The card in hand: one of the plan, or a new one that has no place in it yet. */
	private held: { card: Card; isNew: boolean } | null = null;
	/** The card that was put down last, until something else is done. */
	private fresh: Card | null = null;

	/** `limit`: how many cards there may be. `past`: the shapes the plan had earlier, the oldest first. */
	constructor(
		cards: Cards,
		readonly limit: number,
		past: readonly Cards[] = [],
	) {
		this.plan = cards;
		this.past = [...past];
		this.before = JSON.stringify(cards);
	}

	get cards(): Cards {
		return this.plan;
	}

	get size(): number {
		return sizeOf(this.plan);
	}

	/** True when the plan is no longer as it was in the beginning. */
	get changed(): boolean {
		return JSON.stringify(this.plan) !== this.before;
	}

	get canUndo(): boolean {
		return this.past.length > 0;
	}

	get canAdd(): boolean {
		return this.size < this.limit;
	}

	/** What kind of new card is in hand, if any. */
	get adding(): Addition | null {
		const { held } = this;
		return held?.isNew === true && (held.card.do === "repeat" || held.card.do === "if") ? held.card.do : null;
	}

	/** The plan line by line, and while something is in hand, the places where it can go. */
	get rows(): EditRow[] {
		return this.linesOf(this.plan, [], false).map(({ key, kind, look, text, depth, picked, fresh }) => {
			return { key, kind, look, text, depth, picked, fresh };
		});
	}

	/** What can be changed about the card in hand, or null while there is none of the plan. */
	get tools(): EditTools | null {
		if (this.held === null || this.held.isNew) return null;
		const { card } = this.held;
		const amounts = amountsOf(card);
		const rank = rankOf(card, amounts);
		return {
			amount:
				amounts.length === 0
					? null
					: { text: describeAmount(card, amountOf(card)), less: rank > 0, more: rank < amounts.length - 1 },
			question: card.do === "if",
			place: card.do === "if",
		};
	}

	/** What the player can do now, in a few words. */
	get hint(): string {
		if (this.held === null) return this.canAdd ? EDIT_TEXT.hint.pick : EDIT_TEXT.hint.full(this.limit);
		if (!this.rows.some(({ kind }) => kind === "slot")) return EDIT_TEXT.hint.nowhere(MAX_LEVELS);
		return this.held.isNew ? EDIT_TEXT.hint.placeNew : EDIT_TEXT.hint.place;
	}

	/** Takes up a new card, or puts it away again. */
	add(kind: Addition) {
		this.fresh = null;
		if (this.adding === kind) {
			this.held = null;
			return;
		}
		if (!this.canAdd) return;
		const card: Card =
			kind === "repeat"
				? { do: "repeat", times: null, steps: [] }
				: { do: "if", when: ask("atLeast", YARD.id, FIRST_AMOUNT), steps: [], otherwise: [] };
		this.held = { card, isNew: true };
	}

	/** Presses a line: takes up the card there, lets go of it when it is in hand already, or puts down what is in hand. */
	press(key: string) {
		const line = this.linesOf(this.plan, [], false).find((one) => one.key === key);
		if (line?.kind === "slot") this.putDown(line.inside, line.index);
		if (line === undefined || line.card === null) return;
		this.fresh = null;
		this.held = line.picked ? null : { card: line.card, isNew: false };
	}

	/** Makes the number of the card in hand the next smaller or larger one. */
	changeAmount(by: -1 | 1) {
		const card = this.picked;
		if (card === null) return;
		const amounts = amountsOf(card);
		const amount = amounts[rankOf(card, amounts) + by];
		if (amount !== undefined) this.exchange(card, withAmount(card, amount));
	}

	/** Asks something else of the same store. */
	changeQuestion() {
		const card = this.picked;
		if (card?.do !== "if") return;
		const { is, building } = card.when;
		const kinds: Question["is"][] = ["atLeast", "below"];
		if (Number.isFinite(roomOf(building))) kinds.push("full");
		const count = card.when.is === "full" ? FIRST_AMOUNT : card.when.count;
		this.exchange(card, { ...card, when: ask(after(kinds, is), building, count) });
	}

	/** Asks the same of another store. */
	changePlace() {
		const card = this.picked;
		if (card?.do !== "if") return;
		const { is, building } = card.when;
		const ids = STORES.map(({ id }) => id);
		const count = card.when.is === "full" ? FIRST_AMOUNT : card.when.count;
		this.exchange(card, { ...card, when: ask(is, after(ids, building), count) });
	}

	/** Takes the card in hand out of the plan. What stood inside of it stays. */
	remove() {
		const card = this.picked;
		if (card === null) return;
		const inside = card.do === "repeat" ? card.steps : card.do === "if" ? [...card.steps, ...card.otherwise] : [];
		this.change(replaced(this.plan, card, inside));
		this.held = null;
	}

	/** Makes the plan what it was before the last change, or before it was last put right. */
	undo() {
		const last = this.past.pop();
		if (last === undefined) return;
		this.plan = last;
		this.held = null;
		this.fresh = null;
	}

	/** The card of the plan that is in hand. */
	private get picked(): Card | null {
		return this.held === null || this.held.isNew ? null : this.held.card;
	}

	private change(cards: Cards) {
		this.fresh = null;
		this.past.push(this.plan);
		this.plan = cards;
	}

	/** Puts another card in place of the one in hand, and keeps it in hand. */
	private exchange(card: Card, by: Card) {
		this.change(replaced(this.plan, card, [by]));
		this.held = { card: by, isNew: false };
	}

	private putDown(inside: readonly Turn[], index: number) {
		const { held } = this;
		if (held === null) return;
		const { card, isNew } = held;
		let put: Card = { ...card };
		const cards = withList(this.plan, inside, (list) => {
			const [above, below] = [list.slice(0, index), list.slice(index)];
			if (!isNew || (put.do !== "repeat" && put.do !== "if")) return [...above, put, ...below];
			// What follows in the list goes into a new card: that saves moving it there one by one.
			put = { ...put, steps: below };
			return [...above, put];
		});
		this.change(replaced(cards, card, []));
		this.held = null;
		this.fresh = put;
	}

	/** True when what is in hand can be put before the card with this number in a list. */
	private canPut(list: Cards, inside: readonly Turn[], index: number): boolean {
		const { held } = this;
		if (held === null) return false;
		if (!held.isNew && (list[index] === held.card || list[index - 1] === held.card)) return false;
		const followers = held.isNew ? list.slice(index) : [];
		const nesting = Math.max(nestingOf(held.card), ...followers.map((card) => 1 + nestingOf(card)));
		return inside.length + 1 + nesting <= MAX_LEVELS;
	}

	/** `closed`: nothing can be put in here, because it is part of what is in hand. */
	private linesOf(list: Cards, inside: readonly Turn[], closed: boolean): Line[] {
		const depth = inside.length;
		const lineAt = (index: number, line: Pick<Line, "kind" | "text"> & Partial<Line>): Line => ({
			key: [line.kind, ...inside.map(({ step, otherwise }) => `${step}${otherwise ? "b" : "a"}`), index].join("-"),
			look: null,
			depth,
			picked: false,
			fresh: false,
			card: null,
			inside,
			index,
			...line,
		});
		const slot = (index: number): Line[] => {
			if (closed || !this.canPut(list, inside, index)) return [];
			// An `if` that does nothing otherwise has no line for it yet.
			const opens = list.length === 0 && inside.at(-1)?.otherwise === true;
			return [lineAt(index, { kind: "slot", text: opens ? EDIT_TEXT.putOtherwise : EDIT_TEXT.put })];
		};
		const lines = list.flatMap((card, index): Line[] => {
			const picked = this.held?.card === card;
			const own = lineAt(index, {
				kind: "card",
				text: describeCard(card),
				look: "work",
				picked,
				card,
				fresh: this.fresh === card,
			});
			if (card.do !== "repeat" && card.do !== "if") return [...slot(index), own];
			const within = (cards: Cards, otherwise: boolean) =>
				this.linesOf(cards, [...inside, { step: index, otherwise }], closed || picked);
			const steps = within(card.steps, false);
			const all = [...slot(index), { ...own, look: card.do }, ...steps];
			if (steps.length === 0) all.push(lineAt(index, { kind: "note", text: EDIT_TEXT.empty, depth: depth + 1 }));
			if (card.do === "repeat") return all;
			if (card.otherwise.length > 0)
				all.push({ ...lineAt(index, { kind: "note", text: OTHERWISE }), key: `else-${own.key}` });
			return [...all, ...within(card.otherwise, true)];
		});
		return [...lines, ...slot(list.length)];
	}
}
