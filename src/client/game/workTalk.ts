// What the hero can say and do in front of a worker or a store: the talk, with the choices at its end.
// This module has no rendering dependencies, so it can be unit-tested.

import { CONVERSATIONS, STORE_TALK, WORK_TALK, type Conversation } from "./content.ts";
import type { Deed } from "./cards.ts";
import type { StoreDef } from "./map.ts";
import { countOf, type Stores } from "./stores.ts";
import type { Village } from "./village.ts";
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

const NOTHING: Choice = { label: WORK_TALK.ask.nothing, choose: () => null };

/** The talk with someone who can be taught a job. */
export function talkWithWorker(village: Village, worker: Worker): Talk {
	const { ask } = WORK_TALK;
	const { condition, stop } = worker;
	const own = CONVERSATIONS[worker.id];
	const say = (lines: readonly string[], choices: readonly Choice[] = []): Talk => ({
		speaker: own?.speaker ?? "",
		lines,
		choices,
	});
	const show = (label: string, lines: readonly string[]): Choice => ({
		label,
		choose: () => {
			village.teach(worker);
			return say(lines);
		},
	});
	if (condition === "strolling") return say(own?.lines ?? [], [show(ask.watch, WORK_TALK.watching), NOTHING]);
	if (condition !== "watching") {
		const news = stop === null ? WORK_TALK.news[condition] : WORK_TALK.stopped(stop);
		return say([news], [show(ask.another, WORK_TALK.watching), NOTHING]);
	}

	const more: Choice = { label: ask.more, choose: () => null };
	const giveUp: Choice = {
		label: ask.giveUp,
		choose: () => {
			worker.stopWatching();
			return null;
		},
	};
	if (worker.cards.length === 0) return say(WORK_TALK.nothingSeen, [more, giveUp]);
	const entrust: Choice = {
		label: ask.entrust,
		choose: () => {
			village.entrust(worker);
			return say(WORK_TALK.accepted);
		},
	};
	return say(WORK_TALK.seen(worker.cards.length), [entrust, more, show(ask.again, WORK_TALK.watchingAgain), giveUp]);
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
	choices.push({ label: STORE_TALK.leave, choose: () => null });
	return {
		speaker: STORE_TALK.name(store.kind),
		lines: [total === 0 ? STORE_TALK.empty(room) : STORE_TALK.holds(total, room)],
		choices,
	};
}
