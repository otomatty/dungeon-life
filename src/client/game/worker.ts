// Someone of the village who can be taught a job, and then does it day after day (docs/plan.md).
// This module has no rendering dependencies, so it can be unit-tested.
//
//   strolling --"watch me"--> watching --"please do that"--> working <--> stopped
//   working --after the last card--> done --morning--> working
//   working --around for ever, for nothing--> idle --after a while--> working

import type { Area, Plan, Question } from "../../shared/plan.ts";
import type { Resident, Spot } from "../../shared/save.ts";
import { CARRY, Lesson, type Card, type Deed, type WorkCard } from "./cards.ts";
import { Course } from "./course.ts";
import type { Farm } from "./farm.ts";
import { MAP_DEPTH, MAP_WIDTH, tileAt, tileCenter, type TilePos } from "./map.ts";
import { findRoute, isBeside } from "./route.ts";
import { countOf, type Stores } from "./stores.ts";
import { Walker } from "./walker.ts";
import type { Wanderer } from "./wander.ts";

const WALK_SPEED = 2.2;
const FOLLOW_SPEED = 3.2;
/** Someone who watches the hero comes this close, near enough to be spoken to, and only sets out again once the hero is this far away. */
const FOLLOW_NEAR = 1.3;
const FOLLOW_FAR = 2.4;
const CUT_SECONDS = 0.9;
const HANDLE_SECONDS = 0.7;
/** Someone who has stopped looks this often whether they can go on. */
const LOOK_AGAIN_SECONDS = 1;
/** Someone who finds nothing to do waits this long before they go through their cards once more. */
const IDLE_SECONDS = 5;

/** Why someone cannot go on. Somebody else can do something about each of these. */
export type Stop =
	| { why: "lacking"; item: string }
	| { why: "full"; building: string }
	/** There is no way to where the work is. */
	| { why: "cutOff" };

/** "idle": they have looked at all their cards, or at all that is to be done for ever, and found nothing to do. "done": they have finished for the day. */
export type Condition = "strolling" | "watching" | "working" | "stopped" | "done" | "idle";

/** One thing to do before looking at the plan again. */
interface Errand {
	card: WorkCard;
	/** What they work on, or reach into. They stand beside it. */
	at: TilePos;
	/** How long it still takes once they are there. */
	left: number;
}

interface Job {
	plan: Plan;
	cards: readonly Card[];
}

/** The village around a worker. */
export interface Surroundings {
	farm: Farm;
	stores: Stores;
}

const isSame = (a: TilePos, b: TilePos) => a.tx === b.tx && a.tz === b.tz;

export class Worker {
	readonly items: Record<string, number>;
	/** The tile cut during the last update, so that it can be drawn anew. */
	justCut: TilePos | null = null;
	/** Why they stand still, or null while they can get on. */
	stop: Stop | null = null;
	/** True once they have stood before a store that had no room left. */
	foundFull = false;
	/** True while they have their hands on the work, and not only walk there. */
	labouring = false;
	/** True while their plan is being put right: they wait for it where they are. */
	waiting = false;

	private readonly walker: Walker;
	private job: Job | null = null;
	/** Where they are in their job. At its end they are done for the day. */
	private course = new Course([]);
	private errand: Errand | null = null;
	private pause = 0;
	/** True while they wait because they went around for nothing. */
	private idle = false;
	private lesson: Lesson | null = null;
	/** Where the hero was when they last set out after them, or null while they stay where they are. */
	private followed: TilePos | null = null;
	private homeward = false;

	/** `stroller`: what they do while they have no job. `saved`: what the save tells of them, when it tells of a job. */
	constructor(
		readonly id: string,
		private readonly around: Surroundings,
		private readonly stroller: Wanderer,
		private readonly saved: Resident | null,
	) {
		this.walker = new Walker(stroller, around.farm.blocked);
		this.items = { ...saved?.items };
	}

	get x(): number {
		return this.walker.x;
	}

	get z(): number {
		return this.walker.z;
	}

	get facing(): Spot["facing"] {
		return this.walker.facing;
	}

	get moving(): boolean {
		return this.walker.moving;
	}

	/** The plan they work by, or one from the save that nobody can carry out yet. */
	get planId(): string | null {
		return this.job?.plan.id ?? this.saved?.task?.plan ?? null;
	}

	/** The cards they have in mind: those they have been shown so far, or those of their job. */
	get cards(): readonly Card[] {
		return this.lesson?.cards ?? this.jobCards;
	}

	/** The cards of the job they have, also while they watch something else. */
	get jobCards(): readonly Card[] {
		return this.job?.cards ?? [];
	}

	/** True while they watch what is to come after the job they have. */
	get watchesFurther(): boolean {
		return this.lesson?.further ?? false;
	}

	/** What they have been shown, while they are watching. */
	get seen(): readonly WorkCard[] {
		return this.lesson?.seen ?? [];
	}

	/** Which of their cards they are at, or null while they are not at work. */
	get current(): WorkCard | null {
		return this.lesson === null && !this.idle ? this.course.card : null;
	}

	/** How many cards they can keep in mind, while they are being shown something. */
	get limit(): number | null {
		return this.lesson?.limit ?? null;
	}

	get condition(): Condition {
		if (this.lesson !== null) return "watching";
		if (this.job === null) return "strolling";
		if (this.course.ended) return this.course.fruitful ? "done" : "idle";
		if (this.idle) return "idle";
		return this.stop === null ? "working" : "stopped";
	}

	/**
	 * True while the hero can walk through them: people at work, and those who follow the hero.
	 * On a narrow strip of opened land there is no way around.
	 */
	get letsPass(): boolean {
		return this.homeward || this.condition !== "strolling";
	}

	/** Goes on with a job from where the save left off. Someone who can no longer stand there begins at home. */
	resume(job: Job) {
		const { saved } = this;
		if (saved?.task === undefined || saved.task === null) return;
		if (this.around.farm.isReachableAt(saved.x, saved.z)) {
			this.walker.x = saved.x;
			this.walker.z = saved.z;
			this.walker.facing = saved.facing;
		}
		this.job = job;
		this.course = new Course(job.cards, saved.task);
	}

	/**
	 * Begins to watch the hero. A job they have stays theirs until they are given another.
	 * `known`: the cards that what they are shown is to go on with.
	 */
	watch(limit: number, known: readonly Card[] = []) {
		this.lesson = new Lesson(limit, known);
		this.halt();
		this.followed = null;
	}

	/** Sees the hero do something. Null when they are not watching. */
	see(deed: Deed): ReturnType<Lesson["watch"]> | null {
		return this.lesson?.watch(deed) ?? null;
	}

	/** Stops watching: goes back to the job they had, or home. */
	stopWatching() {
		this.lesson = null;
		this.halt();
		if (this.job !== null) return;
		this.homeward = true;
		this.walker.setOut(this.routeTo(this.stroller.homeTile) ?? []);
	}

	/** Takes on a job and begins with its first card. What they carry they keep. */
	begin(job: Job) {
		this.lesson = null;
		this.halt();
		this.job = job;
		this.course = new Course(job.cards);
	}

	/** A new day: whoever has finished begins again. Whoever has not goes on where they are. */
	dawn() {
		if (this.job !== null && this.course.ended) this.course = new Course(this.job.cards);
	}

	/** `hero`: where the hero is. */
	update(deltaSec: number, hero: { x: number; z: number }) {
		this.justCut = null;
		this.labouring = false;
		if (this.waiting) this.walker.moving = false;
		else if (this.lesson !== null) this.follow(deltaSec, hero);
		else if (this.job !== null) this.work(deltaSec);
		else if (this.homeward) this.goHome(deltaSec);
		else this.stroll(deltaSec, hero);
	}

	/** How they are kept in a save, or null while there is nothing to tell that is not known already. */
	draw(): Resident | null {
		const { job, saved } = this;
		if (job === null) return saved;
		return {
			home: null,
			skills: {},
			...saved,
			id: this.id,
			x: this.x,
			z: this.z,
			facing: this.facing,
			items: { ...this.items },
			task: { plan: job.plan.id, ...this.course.draw() },
		};
	}

	private halt() {
		this.walker.stand();
		this.errand = null;
		this.stop = null;
		this.idle = false;
		this.pause = 0;
	}

	private stroll(deltaSec: number, hero: { x: number; z: number }) {
		const { stroller, walker } = this;
		stroller.update(deltaSec, hero);
		walker.x = stroller.x;
		walker.z = stroller.z;
		walker.facing = stroller.facing;
		walker.moving = stroller.moving;
	}

	private goHome(deltaSec: number) {
		if (!this.walker.walk(deltaSec, WALK_SPEED)) return;
		this.homeward = false;
		this.stroller.x = this.x;
		this.stroller.z = this.z;
	}

	private follow(deltaSec: number, hero: { x: number; z: number }) {
		const { walker } = this;
		const distance = Math.hypot(hero.x - walker.x, hero.z - walker.z);
		if (distance < FOLLOW_NEAR || (this.followed === null && distance < FOLLOW_FAR)) {
			walker.stand();
			walker.face(hero.x, hero.z);
			this.followed = null;
			return;
		}
		const tile = tileAt(hero.x, hero.z);
		if (this.followed === null || !isSame(tile, this.followed)) {
			this.followed = tile;
			walker.setOut(this.routeTo(tile) ?? []);
		}
		walker.walk(deltaSec, FOLLOW_SPEED);
	}

	private routeTo(goal: TilePos): TilePos[] | null {
		return findRoute(this.around.farm, this.walker.tile, (tile) => isSame(tile, goal));
	}

	private routeBeside(goal: TilePos): TilePos[] | null {
		return findRoute(this.around.farm, this.walker.tile, (tile) => isBeside(this.around.farm, tile, goal));
	}

	private work(deltaSec: number) {
		const { errand, walker } = this;
		walker.moving = false;
		if (errand === null) {
			this.pause -= deltaSec;
			if (this.pause <= 0) this.lookAtCards();
			return;
		}
		if (!walker.walk(deltaSec, WALK_SPEED)) return;
		const { x, z } = tileCenter(errand.at.tx, errand.at.tz);
		walker.face(x, z);
		this.labouring = true;
		errand.left -= deltaSec;
		if (errand.left > 0) return;
		this.errand = null;
		this.course.credit(this.carryOut(errand));
	}

	/** Finds the next thing to do: on the card they are at, or on the first one after it that there is something to do for. */
	private lookAtCards() {
		const { course } = this;
		const isSo = (question: Question) => this.around.stores.isSo(question);
		// What kept them may have been put right, or may no longer matter.
		this.stop = null;
		this.idle = false;
		for (let card = course.seek(isSo); card !== "ended"; card = course.seek(isSo)) {
			if (card === "idle") {
				this.idle = true;
				this.pause = IDLE_SECONDS;
				return;
			}
			const next = this.consider(card);
			if (next === null) course.pass();
			else if (!("why" in next)) {
				this.errand = next;
				return;
			} else if (!course.reconsider(isSo)) {
				this.stop = next;
				this.foundFull ||= next.why === "full";
				this.pause = LOOK_AGAIN_SECONDS;
				return;
			}
		}
	}

	/** What to do next for a card. Null when they are through with it, or when there is nothing to do for it. */
	private consider(card: WorkCard): Errand | Stop | null {
		const { stores } = this.around;
		const { item } = card;
		if (card.do === "reap") return this.considerReaping(card);
		const { building } = card.at;
		if (card.do === "put") {
			const left = Math.min(countOf(this.items, item), (card.count ?? Number.POSITIVE_INFINITY) - this.course.done);
			return left <= 0 ? null : this.goTo(card, building, stores.space(building, item) > 0, { why: "full", building });
		}
		const wanted = this.wanted(card);
		return wanted <= 0
			? null
			: this.goTo(card, building, stores.stock(building, item) >= wanted, { why: "lacking", item });
	}

	private considerReaping(card: Extract<WorkCard, { do: "reap" }>): Errand | Stop | null {
		const { farm } = this.around;
		if (countOf(this.items, card.item) >= CARRY) return null;
		if (card.count !== null && this.course.done >= card.count) return null;
		const ripe = ripeTiles(farm, card.at);
		if (ripe.length === 0) return null;
		const within = (tile: TilePos) => ripe.find((spot) => isBeside(farm, tile, spot));
		const from = this.walker.tile;
		const route = findRoute(farm, from, (tile) => within(tile) !== undefined);
		const at = route === null ? undefined : within(route.at(-1) ?? from);
		if (route === null || at === undefined) {
			// What they have cut so far is brought home first. Only when they get at nothing is it worth a word.
			return this.course.done > 0 ? null : { why: "cutOff" };
		}
		this.walker.setOut(route);
		return { card, at, left: CUT_SECONDS };
	}

	/** How many pieces more they are to fetch, to hold as many as the card says. */
	private wanted(card: WorkCard): number {
		return Math.min(card.count ?? CARRY, CARRY) - countOf(this.items, card.item);
	}

	/**
	 * Sends them to a store. They go and see even if nothing can be done there, and stop only once
	 * they stand in front of it. `otherwise`: what they stop for.
	 */
	private goTo(card: WorkCard, building: string, canDo: boolean, otherwise: Stop): Errand | Stop {
		const { farm, stores } = this.around;
		const at = stores.place(building);
		if (at === null) return { why: "cutOff" };
		if (!canDo && isBeside(farm, this.walker.tile, at)) return otherwise;
		const route = this.routeBeside(at);
		if (route === null) return { why: "cutOff" };
		this.walker.setOut(route);
		return { card, at, left: HANDLE_SECONDS };
	}

	/** Does what the errand was for, as far as it can still be done. Returns how many pieces went through their hands. */
	private carryOut({ card, at }: Errand): number {
		const { farm, stores } = this.around;
		const { item } = card;
		if (card.do === "put") {
			return stores.put(
				card.at.building,
				item,
				(card.count ?? Number.POSITIVE_INFINITY) - this.course.done,
				this.items,
			);
		}
		if (card.do === "take") {
			const wanted = this.wanted(card);
			// Half of it would be of no use to them, and someone else may be waiting for it.
			return stores.stock(card.at.building, item) < wanted
				? 0
				: stores.take(card.at.building, item, wanted, this.items);
		}
		// The hero may have been quicker.
		if (farm.jobAt(at.tx, at.tz) !== "cut" || farm.work(at.tx, at.tz) === null) return 0;
		this.items[item] = countOf(this.items, item) + 1;
		this.justCut = at;
		return 1;
	}
}

/** The tiles of an area where something can be cut. */
export function ripeTiles(farm: Farm, area: Area): TilePos[] {
	const ripe: TilePos[] = [];
	for (let tz = area.tz; tz < Math.min(area.tz + area.depth, MAP_DEPTH); tz++) {
		for (let tx = area.tx; tx < Math.min(area.tx + area.width, MAP_WIDTH); tx++) {
			if (farm.jobAt(tx, tz) === "cut") ripe.push({ tx, tz });
		}
	}
	return ripe;
}
