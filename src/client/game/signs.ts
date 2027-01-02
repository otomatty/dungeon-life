import type { Facing } from "../../shared/save.ts";
import { sizeOf, worksIn, type Card } from "./cards.ts";
import { complaint, describeCard, nameOf, OTHERWISE, TEXT } from "./content.ts";
import type { Farm } from "./farm.ts";
import { heightAt, STORES, tileCenter, type TilePos } from "./map.ts";
import { countOf } from "./stores.ts";
import type { Village } from "./village.ts";
import { ripeTiles, type Worker } from "./worker.ts";
import { facingTowards } from "./wander.ts";

// What the player is told about the work of the village: what hangs over people's heads and over
// the stores, and the cards of a plan. Where it goes on the screen is up to Game.ts and ui.ts.

/** How far away the hero can talk to someone, or look into something. */
export const REACH = 1.5;
/** How high a tag hangs over someone's feet, and over the ground of a store, in world units. */
const HEAD_HEIGHT = 1.45;
const STORE_HEIGHT = 1.3;

/** A few words or a number that hang at a point of the world. */
export interface Sign {
	/** Whose it is. */
	id: string;
	/** What they say, or "" when they say nothing. */
	words: string;
	/** What they hold, and how much of it. */
	goods: { icon: "grass"; count: string } | null;
	/** True when there is no room left. */
	full: boolean;
	x: number;
	y: number;
	z: number;
}

/** The room that a tag takes up on the screen, in pixels. `x`: its middle. `y`: its lower edge. */
export interface Room {
	x: number;
	y: number;
	width: number;
	height: number;
}

/**
 * How high each of these tags is to hang, so that all of them can be read: the first stays where it
 * is, and every other one goes up until it is clear of those before it.
 */
export function spread(tags: readonly Room[]): number[] {
	const placed: Room[] = [];
	for (const tag of tags) {
		let { y } = tag;
		const inTheWay = () =>
			placed.find(
				(other) =>
					Math.abs(other.x - tag.x) < (other.width + tag.width) / 2 &&
					other.y - other.height < y &&
					y - tag.height < other.y,
			);
		for (let other = inTheWay(); other !== undefined; other = inTheWay()) y = other.y - other.height;
		placed.push({ ...tag, y });
	}
	return placed.map(({ y }) => y);
}

/** One line of a plan. `depth`: inside of how many other cards it stands. */
export interface PlanRow {
	text: string;
	depth: number;
}

/** What someone has in mind: the cards of their plan, from the top. */
export interface PlanPanel {
	title: string;
	/** A few words beside the title, such as how many cards there is still room for. */
	note: string;
	rows: readonly PlanRow[];
	/** Which row they are at, or null. */
	current: number | null;
}

/** Everything that hangs over the village. People who have nothing to say and hold nothing have no sign. */
export function signsOf({ stores, workers }: Village): Sign[] {
	const inUse = STORES.filter(({ id }) => stores.isInUse(id));
	const signs = inUse.map(({ id, tx, tz }): Sign => {
		const { total, room } = stores.fill(id);
		const { x, z } = tileCenter(tx, tz);
		const goods = { icon: "grass", count: Number.isFinite(room) ? `${total} / ${room}` : `${total}` } as const;
		return { id, words: "", goods, full: total >= room, x, y: heightAt(x, z) + STORE_HEIGHT, z };
	});
	for (const { id, x, z, items, stop, condition } of workers) {
		const words = stop === null ? TEXT.overHead[condition] : complaint(stop);
		const carried = countOf(items, "grass");
		if (words === "" && carried === 0) continue;
		signs.push({
			id,
			words,
			goods: carried === 0 ? null : { icon: "grass", count: `${carried}` },
			full: false,
			x,
			y: heightAt(x, z) + HEAD_HEIGHT,
			z,
		});
	}
	return signs;
}

/** The lines of a plan, with the card each of them stands for. */
function rowsOf(cards: readonly Card[], depth = 0): (PlanRow & { card: Card | null })[] {
	return cards.flatMap((card) => {
		const row = { card, text: describeCard(card), depth };
		if (card.do !== "repeat" && card.do !== "if") return [row];
		const inside = [row, ...rowsOf(card.steps, depth + 1)];
		if (card.do === "repeat" || card.otherwise.length === 0) return inside;
		return [...inside, { card: null, text: OTHERWISE, depth }, ...rowsOf(card.otherwise, depth + 1)];
	});
}

/** The cards to show: those of whoever is watching, or else of the one the hero talks with, if they have been taught any. */
export function planToShow({ watcher }: Village, spokenTo: Worker | null): PlanPanel | null {
	const worker = watcher ?? spokenTo;
	if (worker === null || (worker !== watcher && worker.cards.length === 0)) return null;
	const name = nameOf(worker.id);
	const rows = rowsOf(worker.cards);
	const current = worker.current === null ? -1 : rows.findIndex(({ card }) => card === worker.current);
	return {
		title: worker === watcher ? TEXT.watchingPlan(name) : TEXT.plan(name),
		note: worker.limit === null ? "" : `${sizeOf(worker.cards)} / ${worker.limit}`,
		rows: rows.map(({ text, depth }) => ({ text, depth })),
		current: current === -1 ? null : current,
	};
}

/** The land that is being left to whoever is watching, as far as there is still something to cut. */
export function landToShow({ watcher }: Village, farm: Farm): TilePos[] {
	return worksIn(watcher?.cards ?? []).flatMap((card) => (card.do === "reap" ? ripeTiles(farm, card.at) : []));
}

/** Whom to look at next: the one after `last`, and after the last of them nobody, which is the hero again. */
export function nextToLookAt(stopped: readonly Worker[], last: Worker | null): Worker | null {
	if (last === null) return stopped[0] ?? null;
	const index = stopped.indexOf(last);
	return index === -1 ? null : (stopped[index + 1] ?? null);
}

/**
 * The nearest of the things within reach that the hero looks at, or else the nearest of all.
 * Whoever follows the hero about must not get between them and what they look at.
 */
export function nearestTo<T extends { readonly x: number; readonly z: number }>(
	things: readonly T[],
	hero: { x: number; z: number; facing: Facing },
	reach: number,
): T | null {
	let found: T | null = null;
	let least = Number.POSITIVE_INFINITY;
	for (const thing of things) {
		const [dx, dz] = [thing.x - hero.x, thing.z - hero.z];
		const distance = Math.hypot(dx, dz);
		if (distance >= reach) continue;
		const rank = facingTowards(dx, dz) === hero.facing ? distance : distance + reach;
		if (rank >= least) continue;
		found = thing;
		least = rank;
	}
	return found;
}
