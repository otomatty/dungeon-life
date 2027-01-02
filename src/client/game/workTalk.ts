// What the hero can say and do in front of a worker or a store: the talk, with the choices at its end.
// This module has no rendering dependencies, so it can be unit-tested.

import { CONVERSATIONS, STORE_TALK, TALLY_TALK, WORK_TALK, type Conversation } from "./content.ts";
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

const NOTHING: Choice = { label: WORK_TALK.ask.nothing, choose: () => null };

/** The talk with someone who can be taught a job. `putRight`: opens the plan they work by. */
export function talkWithWorker(village: Village, worker: Worker, putRight: () => void): Talk {
	const { ask } = WORK_TALK;
	const { condition, stop } = worker;
	const own = CONVERSATIONS[worker.id];
	const say = (lines: readonly string[], choices: readonly Choice[] = []): Talk => ({
		speaker: own?.speaker ?? "",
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
	if (condition === "strolling") return say(own?.lines ?? [], [show(ask.watch, WORK_TALK.watching), NOTHING]);
	if (condition !== "watching") {
		const lines = [stop === null ? WORK_TALK.news[condition] : WORK_TALK.stopped(stop)];
		const choices = [show(ask.another, WORK_TALK.watching), NOTHING];
		if (!village.hasTally) return say(stop?.why === "full" ? [...lines, WORK_TALK.askPeddler] : lines, choices);
		const edit: Choice = {
			label: ask.edit,
			choose: () => {
				putRight();
				return null;
			},
		};
		return say(lines, [edit, show(ask.next, WORK_TALK.watchingOn, true), ...choices]);
	}

	const more: Choice = { label: ask.more, choose: () => null };
	const giveUp: Choice = {
		label: ask.giveUp,
		choose: () => {
			worker.stopWatching();
			return null;
		},
	};
	const { seen } = worker;
	if (seen.length === 0) return say(WORK_TALK.nothingSeen, [more, giveUp]);
	const entrust: Choice = {
		label: ask.entrust,
		choose: () => {
			village.entrust(worker);
			return say(WORK_TALK.accepted);
		},
	};
	const again = show(ask.again, WORK_TALK.watchingAgain, worker.watchesFurther);
	return say(WORK_TALK.seen(seen.length), [entrust, more, again, giveUp]);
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
	choices.push({ label: STORE_TALK.leave, choose: () => null });
	return {
		speaker: STORE_TALK.name(store.kind),
		lines: [total === 0 ? STORE_TALK.empty(room) : STORE_TALK.holds(total, room)],
		choices,
	};
}
