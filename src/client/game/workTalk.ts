// What the hero can say and do in front of a worker or a store: the talk, with the choices at its end.
// This module has no rendering dependencies, so it can be unit-tested.

import { ASK, CONVERSATIONS, nameOf, STORE_TALK, TALLY_TALK, wordsOf, type Conversation } from "./content.ts";
import type { Deed } from "./cards.ts";
import type { StoreDef } from "./map.ts";
import { countOf, type Stores } from "./stores.ts";
import { TALLY, type Village } from "./village.ts";
import type { Worker } from "./worker.ts";

/** One thing to answer once everything has been said. */
export interface Choice {
	label: string;
	/** Returns what is said next, or null when the talk is over. */
	choose(): Talk | null;
}

export interface Talk extends Conversation {
	choices?: readonly Choice[];
}

/** A choice that ends the talk. `last`: what the hero does with that. */
const ending = (label: string, last?: () => void): Choice => ({
	label,
	choose: () => {
		last?.();
		return null;
	},
});
const NOTHING = ending(ASK.nothing);

/** The talk with someone who can be taught a job. `putRight`: opens the plan they work by. */
export function talkWithWorker(village: Village, worker: Worker, putRight: () => void): Talk {
	const { condition, stop } = worker;
	const words = wordsOf(worker.id);
	const say = (lines: readonly string[], choices: readonly Choice[] = []): Talk => ({
		speaker: nameOf(worker.id),
		lines,
		choices,
	});
	const show = (label: string, lines: readonly string[], further = false): Choice => ({
		label,
		choose: () => {
			village.teach(worker, further);
			return say(lines);
		},
	});
	if (condition === "strolling") {
		return say(CONVERSATIONS[worker.id]?.lines ?? [], [show(ASK.watch, words.watching), NOTHING]);
	}
	if (condition === "watching") {
		const more = ending(ASK.more);
		const giveUp = ending(ASK.giveUp, () => {
			worker.stopWatching();
		});
		const { seen } = worker;
		if (seen.length === 0) return say(words.nothingSeen, [more, giveUp]);
		const entrust: Choice = {
			label: ASK.entrust,
			choose: () => {
				village.entrust(worker);
				return say(words.accepted);
			},
		};
		const again = show(ASK.again, words.watchingAgain, worker.watchesFurther);
		return say(words.seen(seen.length), [entrust, more, again, giveUp]);
	}

	const news = stop === null ? words.news[condition] : words.stopped(stop);
	if (condition === "listening") return say([news]);
	if (worker.visiting !== null) {
		const giveUp = ending(ASK.giveUp, () => {
			worker.turnBack();
		});
		return say([news], [giveUp, NOTHING]);
	}
	const choices = [show(ASK.another, words.watching), NOTHING];
	const pupils = village.pupilsOf(worker);
	if (pupils.length > 0) {
		const send = (pupil: Worker): Choice => ({
			label: ASK.passOnTo(pupil.id, pupil.jobCards.length > 0),
			choose: () => {
				village.send(worker, pupil);
				return say(words.setOut);
			},
		});
		const ask = say(words.toWhom, [...pupils.map((pupil) => send(pupil)), ending(ASK.giveUp)]);
		choices.unshift({ label: ASK.passOn, choose: () => ask });
	}
	if (!village.hasTally) return say(stop?.why === "full" ? [news, words.askPeddler] : [news], choices);
	return say([news], [ending(ASK.edit, putRight), show(ASK.next, words.watchingOn, true), ...choices]);
}

/** The talk with the peddler, who has the tally stick for those who need it. `hands`: what the hero has. */
export function talkWithPeddler(village: Village, hands: Record<string, number>): Talk {
	const { speaker, lines } = CONVERSATIONS["peddler"] ?? { speaker: "", lines: [] };
	if (!village.needsTally) return { speaker, lines };
	const accept: Choice = {
		label: TALLY_TALK.accept,
		choose: () => {
			hands[TALLY] = 1;
			village.receiveTally();
			return { speaker, lines: TALLY_TALK.given };
		},
	};
	return { speaker, lines: TALLY_TALK.offer, choices: [accept] };
}

/**
 * What can be done at a store. `hands`: what the hero has. `onMoved`: told what the hero did,
 * once they have put something in or taken something out.
 */
export function talkAtStore(
	store: StoreDef,
	stores: Stores,
	hands: Record<string, number>,
	onMoved: (deed: Deed) => void,
): Talk {
	const item = "grass";
	const { id: building } = store;
	if (!stores.isInUse(building)) return { speaker: STORE_TALK.unusedName, lines: [STORE_TALK.unused] };
	const { total, room } = stores.fill(building);
	const choices: Choice[] = [];
	const fits = Math.min(countOf(hands, item), stores.space(building, item));
	if (fits > 0) {
		choices.push({
			label: STORE_TALK.put(item, fits),
			choose: () => {
				stores.put(building, item, fits, hands);
				onMoved({ do: "put", item, count: null, building });
				return null;
			},
		});
	}
	const stock = stores.stock(building, item);
	if (stock > 0) {
		choices.push({
			label: STORE_TALK.take(item, stock),
			choose: () => {
				stores.take(building, item, stock, hands);
				onMoved({ do: "take", item, count: stock, building });
				return null;
			},
		});
	}
	choices.push(ending(STORE_TALK.leave));
	return {
		speaker: STORE_TALK.name(store.kind),
		lines: [total === 0 ? STORE_TALK.empty(room) : STORE_TALK.holds(total, room)],
		choices,
	};
}
