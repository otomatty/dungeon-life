// Where someone is in their plan, and which piece of work comes next. Cards may stand inside of other
// cards, which have them done again and again, or only when something is so (docs/plan.md).
// This module has no rendering dependencies, so it can be unit-tested.

import type { Mark, Question, Task } from "../../shared/plan.ts";
import type { Card, WorkCard } from "./cards.ts";

/** One list of cards they are inside of: the plan itself, or what stands inside of a card. */
interface Level extends Mark {
	cards: readonly Card[];
	/** How many times they are to go through the list. Null: for ever. */
	times: number | null;
	/** What was asked before they went in here. */
	when: Question | null;
	/** True once they have got something done since they began with the first card of the list. */
	fruitful: boolean;
}

/** Answers what an `if` asks about the village, as it is now. */
type Ask = (question: Question) => boolean;

function levelOf(cards: readonly Card[], times: number | null = 1): Level {
	return { cards, times, when: null, step: 0, round: 0, otherwise: false, fruitful: false };
}

function markOf({ step, round, otherwise }: Level): Mark {
	return { step, round, otherwise };
}

/** The list inside of a card that a mark of a save lies in, or null when there is none of the kind. */
function levelInside(card: Card | undefined, otherwise: boolean): Level | null {
	if (card?.do === "repeat") return otherwise ? null : levelOf(card.steps, card.times);
	if (card?.do !== "if") return null;
	return { ...levelOf(otherwise ? card.otherwise : card.steps), when: card.when, otherwise };
}

export class Course {
	/** How much of the card they are at is done. */
	done = 0;
	private readonly plan: Level;
	/** The lists inside of the plan, from the outside inwards. */
	private inner: Level[] = [];

	/** `saved`: where the save left off. When that does not fit the cards, they begin with the first one. */
	constructor(cards: readonly Card[], saved: Pick<Task, "marks" | "done"> | null = null) {
		this.plan = levelOf(cards);
		if (saved !== null && !this.goTo(saved.marks, saved.done)) {
			this.plan = levelOf(cards);
			this.inner = [];
		}
	}

	/** The piece of work they are at, or null when that is still to be found out. */
	get card(): WorkCard | null {
		const card = this.level.cards[this.level.step];
		return card === undefined || card.do === "repeat" || card.do === "if" ? null : card;
	}

	/** True once they are through with the last card of the plan. */
	get ended(): boolean {
		return this.inner.length === 0 && this.plan.step >= this.plan.cards.length;
	}

	/** True once they have got something done since they began with the first card of the plan. */
	get fruitful(): boolean {
		return this.plan.fruitful;
	}

	/**
	 * Finds the piece of work they are at, going into cards and around on the way. "idle": they went
	 * through all there is to do for ever, and got nothing done; the next time they begin with it anew.
	 * So however a plan is made, this comes to an end.
	 */
	seek(isSo: Ask): WorkCard | "ended" | "idle" {
		while (!this.ended) {
			const { level } = this;
			const card = level.cards[level.step];
			if (card === undefined) {
				if (!this.finish(level)) return "idle";
			} else if (card.do === "repeat") {
				if (card.times === 0) this.pass();
				else this.inner.push(levelOf(card.steps, card.times));
			} else if (card.do === "if") {
				const otherwise = !isSo(card.when);
				this.inner.push({ ...levelOf(otherwise ? card.otherwise : card.steps), when: card.when, otherwise });
			} else return card;
		}
		return "ended";
	}

	/** They are through with the card they are at. */
	pass() {
		this.level.step++;
		this.done = 0;
	}

	/** They got this much done for the card they are at. */
	credit(count: number) {
		if (count === 0) return;
		this.done += count;
		for (const level of [this.plan, ...this.inner]) level.fruitful = true;
	}

	/**
	 * For someone who cannot go on: if they have got nothing done yet inside of an `if`, and the answer
	 * to it has changed in the meantime, they go back to it. Somebody else may have been quicker.
	 */
	reconsider(isSo: Ask): boolean {
		const changed = this.inner.findIndex(
			({ when, otherwise, fruitful }) => when !== null && !fruitful && isSo(when) === otherwise,
		);
		if (changed === -1) return false;
		this.inner.splice(changed);
		this.done = 0;
		return true;
	}

	/**
	 * For the save, which has no room for what they passed over without getting anything done. So where
	 * they have got nothing done yet, it says where they began with that: at the first card of the
	 * round, or at the question of an `if`. Whoever goes on from there passes over the same cards.
	 */
	draw(): Pick<Task, "marks" | "done"> {
		const levels = [this.plan, ...this.inner];
		const barren = levels.findIndex(({ fruitful }) => !fruitful);
		const marks = (barren === -1 ? levels : levels.slice(0, barren)).map((level) => markOf(level));
		const begun = levels[barren];
		if (begun !== undefined && begun.when === null) marks.push({ ...markOf(begun), step: 0 });
		return { marks, done: this.done };
	}

	private get level(): Level {
		return this.inner.at(-1) ?? this.plan;
	}

	/** At the end of a list inside of a card: goes around once more, or on to what follows the card. False when they went around for ever for nothing. */
	private finish(level: Level): boolean {
		const { times, fruitful } = level;
		if (fruitful) level.round++;
		// What got them nothing will not get them anything the next time either.
		if (times === null || (fruitful && level.round < times)) {
			level.step = 0;
			level.fruitful = false;
		} else {
			this.inner.pop();
			this.pass();
		}
		return times !== null || fruitful;
	}

	/** Goes to where the marks of a save say. False when they do not fit the cards. */
	private goTo([first, ...others]: readonly Mark[], done: number): boolean {
		if (first === undefined) return false;
		this.plan.step = first.step;
		for (const { step, round, otherwise } of others) {
			const level = levelInside(this.level.cards[this.level.step], otherwise);
			if (level === null) return false;
			this.inner.push({ ...level, step, round });
		}
		const levels = [this.plan, ...this.inner];
		if (levels.some(({ step, cards }) => step > cards.length)) return false;
		this.done = done;
		// `draw` leaves out what got them nothing. So they did something in every list in which they are past the first card.
		for (const [index, level] of levels.entries()) {
			const further = levels.slice(index + 1).some(({ step, round }) => step > 0 || round > 0);
			level.fruitful = done > 0 || level.step > 0 || further;
		}
		return true;
	}
}
