// What is kept where in the village.
// This module has no rendering dependencies, so it can be unit-tested.

import type { Question } from "../../shared/plan.ts";
import type { Building, Items } from "../../shared/save.ts";
import { STORES, type StoreDef } from "./map.ts";

/** How many pieces a store has room for, and what may be put there. */
const STORE_KINDS: Readonly<Record<StoreDef["kind"], { room: number; holds: readonly string[] }>> = {
	yard: { room: 12, holds: ["grass"] },
	// What is heaped up here rots down for the fields (#32), so there is always room on top.
	compost: { room: Number.POSITIVE_INFINITY, holds: ["grass"] },
};

/** How many pieces a store has room for, which may be without end. */
export function roomOf(building: string): number {
	const store = STORES.find(({ id }) => id === building);
	return store === undefined ? 0 : STORE_KINDS[store.kind].room;
}

/** How much there is of something. */
export function countOf(items: Items, item: string): number {
	return items[item] ?? 0;
}

interface Store {
	def: StoreDef;
	items: Record<string, number>;
}

export class Stores {
	private readonly stores: ReadonlyMap<string, Store>;

	/**
	 * `buildings`: what the save tells of them. Those it does not mention are empty.
	 * `compostInUse`: whether anyone has told the hero yet what can be done with the grass.
	 */
	constructor(
		private readonly buildings: readonly Building[],
		public compostInUse = true,
	) {
		this.stores = new Map(
			STORES.map((def) => {
				const saved = buildings.find((building) => building.id === def.id);
				return [def.id, { def, items: { ...saved?.items } }];
			}),
		);
	}

	/** Where a store stands, or null when there is none of that name. */
	place(id: string): StoreDef | null {
		return this.stores.get(id)?.def ?? null;
	}

	/** False for a store that nobody has thought of using yet. Once something has lain in it, it stays in use. */
	isInUse(id: string): boolean {
		return this.place(id)?.kind !== "compost" || this.compostInUse || this.buildings.some((one) => one.id === id);
	}

	/** How much of something lies in a store. */
	stock(id: string, item: string): number {
		return countOf(this.stores.get(id)?.items ?? {}, item);
	}

	/** How much there is in a store altogether, and how much it has room for, which may be without end. */
	fill(id: string): { total: number; room: number } {
		const store = this.stores.get(id);
		if (store === undefined) return { total: 0, room: 0 };
		const total = Object.values(store.items).reduce((sum, count) => sum + count, 0);
		return { total, room: STORE_KINDS[store.def.kind].room };
	}

	/** How much more of something a store can take in. */
	space(id: string, item: string): number {
		const store = this.stores.get(id);
		if (store === undefined || !this.isInUse(id) || !STORE_KINDS[store.def.kind].holds.includes(item)) return 0;
		const { total, room } = this.fill(id);
		return Math.max(0, room - total);
	}

	/** The answer to what a plan asks about a store. About one that is not there, nothing is so. */
	isSo(question: Question): boolean {
		const { building } = question;
		if (!this.stores.has(building)) return false;
		if (question.is === "full") {
			const { total, room } = this.fill(building);
			return total >= room;
		}
		const isEnough = this.stock(building, question.item) >= question.count;
		return question.is === "atLeast" ? isEnough : !isEnough;
	}

	/** Moves up to `count` pieces out of someone's hands into a store. Returns how many fitted. */
	put(id: string, item: string, count: number, hands: Record<string, number>): number {
		const moved = Math.min(count, countOf(hands, item), this.space(id, item));
		this.move(id, item, moved, hands);
		return moved;
	}

	/** Moves up to `count` pieces out of a store into someone's hands. Returns how many there were. */
	take(id: string, item: string, count: number, hands: Record<string, number>): number {
		const moved = Math.min(count, this.stock(id, item));
		this.move(id, item, -moved, hands);
		return moved;
	}

	/** The buildings for the save: those it told of, as they are now, and the stores that have come into use. */
	draw(): Building[] {
		const known = this.buildings.map((building) => {
			const store = this.stores.get(building.id);
			return store === undefined ? building : { ...building, items: { ...store.items } };
		});
		const isKnown = (id: string) => this.buildings.some((building) => building.id === id);
		const added = [...this.stores.values()]
			.filter(({ def, items }) => !isKnown(def.id) && Object.keys(items).length > 0)
			.map(({ def, items }) => ({ id: def.id, kind: def.kind, place: null, level: 1, work: 0, items: { ...items } }));
		return [...known, ...added];
	}

	/** `count`: how many pieces go in, or come out when it is less than nothing. */
	private move(id: string, item: string, count: number, hands: Record<string, number>) {
		const items = this.stores.get(id)?.items;
		if (items === undefined || count === 0) return;
		items[item] = countOf(items, item) + count;
		hands[item] = countOf(hands, item) - count;
	}
}
