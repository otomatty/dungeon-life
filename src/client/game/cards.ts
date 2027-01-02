// The cards a plan is made of, as far as the people of the village can do them, and how they learn
// them by watching the hero (docs/plan.md). This module has no rendering dependencies, so it can be unit-tested.

import type { Area, Question, Step } from "../../shared/plan.ts";
import { MAP_DEPTH, MAP_WIDTH, type TilePos } from "./map.ts";

/**
 * A piece of work someone can do. The other kinds of cards come later (#72, #32), and nothing but
 * the weeds of the wasteland grows yet.
 */
export type WorkCard =
	| { do: "reap"; item: "grass"; count: number | null; at: Area }
	| { do: "take" | "put"; item: string; count: number | null; at: { building: string } };

/** A piece of work, or a card that holds others. */
export type Card =
	| WorkCard
	/** `times`: how many times they are to be done, or null for ever. */
	| { do: "repeat"; times: number | null; steps: readonly Card[] }
	| { do: "if"; when: Question; steps: readonly Card[]; otherwise: readonly Card[] };

/** Something the hero has just done in front of someone who watches. */
export type Deed =
	| { do: "reap"; item: "grass"; at: TilePos }
	| { do: "take" | "put"; item: string; count: number | null; building: string };

/** How many pieces of one kind someone can carry. */
export const CARRY = 10;
/** How many cards someone can keep in mind, at every stage of the village. */
const CARD_LIMITS = [6, 12, 20] as const;
/** The wasteland has no edges to go by: someone who is shown a tile also cuts this far around it. */
const AROUND = 2;

export function cardLimit(stage: number): number {
	return CARD_LIMITS[stage - 1] ?? CARD_LIMITS[2];
}

/** The cards of a plan, or null when there is something in it that nobody can do yet. */
export function cardsOf({ steps }: { steps: readonly Step[] }): Card[] | null {
	const cards: Card[] = [];
	for (const step of steps) {
		const card = cardOf(step);
		if (card === null) return null;
		cards.push(card);
	}
	return cards;
}

function cardOf(step: Step): Card | null {
	if (step.do === "repeat") {
		const steps = cardsOf(step);
		return steps === null ? null : { do: "repeat", times: step.times, steps };
	}
	if (step.do === "if") {
		const steps = cardsOf(step);
		const otherwise = cardsOf({ steps: step.otherwise });
		return steps === null || otherwise === null ? null : { do: "if", when: step.when, steps, otherwise };
	}
	const { item, count, at } = step;
	if (item === null || at === null) return null;
	if (step.do === "reap" && item === "grass" && "width" in at) return { do: "reap", item, count, at };
	if ((step.do === "take" || step.do === "put") && "building" in at) return { do: step.do, item, count, at };
	return null;
}

/** How many cards there are altogether, those inside of others too. */
export function sizeOf(cards: readonly Card[]): number {
	let size = 0;
	for (const card of cards) {
		size += 1;
		if (card.do === "repeat" || card.do === "if") size += sizeOf(card.steps);
		if (card.do === "if") size += sizeOf(card.otherwise);
	}
	return size;
}

/** The pieces of work in a plan, those inside of other cards too. */
export function worksIn(cards: readonly Card[]): WorkCard[] {
	return cards.flatMap((card) => {
		if (card.do === "repeat") return worksIn(card.steps);
		return card.do === "if" ? worksIn([...card.steps, ...card.otherwise]) : [card];
	});
}

/** A plan with more cards after its last. What comes after a card that goes on for ever is never done, so there they go inside of it. */
function followedBy(cards: readonly Card[], more: readonly Card[]): Card[] {
	const last = cards.at(-1);
	if (last?.do !== "repeat" || last.times !== null) return [...cards, ...more];
	return [...cards.slice(0, -1), { ...last, steps: followedBy(last.steps, more) }];
}

export function isInArea({ tx, tz }: TilePos, area: Area): boolean {
	return tx >= area.tx && tx < area.tx + area.width && tz >= area.tz && tz < area.tz + area.depth;
}

/** The land someone takes care of once they have been shown one tile of it. */
function areaAround({ tx, tz }: TilePos): Area {
	const [west, north] = [Math.max(0, tx - AROUND), Math.max(0, tz - AROUND)];
	return {
		tx: west,
		tz: north,
		width: Math.min(MAP_WIDTH, tx + AROUND + 1) - west,
		depth: Math.min(MAP_DEPTH, tz + AROUND + 1) - north,
	};
}

/** True when a deed only goes on with the work on a card: the same thing in the same place. */
function goesOn(card: WorkCard, deed: Deed): boolean {
	if (card.item !== deed.item) return false;
	if (deed.do === "reap") return card.do === "reap" && isInArea(deed.at, card.at);
	return card.do === deed.do && "building" in card.at && card.at.building === deed.building;
}

/** What someone has seen so far of the work they are being shown. */
export class Lesson {
	private readonly learned: WorkCard[] = [];

	/** `known`: the cards of the plan that goes on with what they are shown. */
	constructor(
		readonly limit: number,
		private readonly known: readonly Card[] = [],
	) {}

	/** All they have in mind: what they knew, and then what they have seen. */
	get cards(): readonly Card[] {
		return this.learned.length === 0 ? this.known : followedBy(this.known, this.learned);
	}

	/** True when what they are shown goes on with a plan they know. */
	get further(): boolean {
		return this.known.length > 0;
	}

	/** What they have been shown this time. */
	get seen(): readonly WorkCard[] {
		return this.learned;
	}

	/**
	 * Watches the hero do something. "new": that is one more card. "known": it only goes on with the
	 * last card. "tooMuch": there is no room for it in their head.
	 */
	watch(deed: Deed): "new" | "known" | "tooMuch" {
		const last = this.learned.at(-1);
		if (last !== undefined && goesOn(last, deed)) return "known";
		if (sizeOf(this.known) + this.learned.length >= this.limit) return "tooMuch";
		if (deed.do === "reap") this.learned.push({ do: "reap", item: deed.item, count: null, at: areaAround(deed.at) });
		else {
			// The hero may have taken more than anyone else can carry.
			const count = deed.count === null ? null : Math.min(deed.count, CARRY);
			this.learned.push({ do: deed.do, item: deed.item, count, at: { building: deed.building } });
		}
		return "new";
	}
}
