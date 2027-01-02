// The people of the village at work, and what they share: stores and plans (docs/plan.md).
// This module has no rendering dependencies, so it can be unit-tested.

import type { Plan } from "../../shared/plan.ts";
import type { SaveData } from "../../shared/save.ts";
import { cardLimit, cardsOf, type Card, type Deed } from "./cards.ts";
import type { Farm } from "./farm.ts";
import { PlanEdit } from "./planEdit.ts";
import { Stores } from "./stores.ts";
import type { Wanderer } from "./wander.ts";
import { Worker } from "./worker.ts";

/** Who can be taught a job. */
export const TEACHABLE: readonly string[] = ["youngMan", "youngWoman", "fisher"];
/** The tally stick, among the things the hero has at hand. With it, the cards of a plan can be put right. */
export const TALLY = "tally";
/** Until the village goes through its stages (#30), the tally stick brings what belongs to this one. */
const TALLY_STAGE = 2;
/** How many earlier shapes of someone's plan are kept in mind, until the game is closed. */
const KEPT_SHAPES = 10;

export class Village {
	readonly stores: Stores;
	readonly workers: Worker[] = [];
	private readonly plans: Map<string, Plan>;
	/** The shapes that plans had before they were changed, the oldest first, by the one who works by them. */
	private readonly earlier = new Map<string, readonly (readonly Card[])[]>();

	/**
	 * `origin`: the village as the save tells of it. What is not in use yet is handed back as it was.
	 * `tallied`: whether the hero has the tally stick.
	 */
	constructor(
		private readonly origin: SaveData["village"],
		private readonly farm: Farm,
		private tallied = false,
	) {
		this.stores = new Stores(origin.buildings, tallied);
		this.plans = new Map(origin.plans.map((plan) => [plan.id, plan]));
	}

	/** Lets someone learn a job, or go on with the one they had. `stroller`: what they do otherwise. */
	addWorker(id: string, stroller: Wanderer): Worker {
		const saved = this.origin.residents.find((resident) => resident.id === id) ?? null;
		const around = { farm: this.farm, stores: this.stores, workers: this.workers };
		const worker = new Worker(id, around, stroller, saved);
		const plan = this.plans.get(saved?.task?.plan ?? "");
		const cards = plan === undefined ? null : cardsOf(plan);
		if (plan !== undefined && cards !== null) worker.resume({ plan, cards });
		this.workers.push(worker);
		return worker;
	}

	/** Those who stand still, because they cannot go on or because they find nothing to do. */
	get stopped(): Worker[] {
		return this.workers.filter(({ condition }) => condition === "stopped" || condition === "idle");
	}

	/** Who is watching what the hero does, if anyone. */
	get watcher(): Worker | null {
		return this.workers.find((worker) => worker.condition === "watching") ?? null;
	}

	/** True once the hero has the tally stick. */
	get hasTally(): boolean {
		return this.tallied;
	}

	/** True when it is time for the tally stick: someone did not know where to put things. */
	get needsTally(): boolean {
		return !this.tallied && this.workers.some(({ foundFull }) => foundFull);
	}

	/** The hero is given the tally stick, and told what the compost is good for. */
	receiveTally() {
		this.tallied = true;
		this.stores.compostInUse = true;
	}

	/** How many cards someone can keep in mind. */
	private get limit(): number {
		return cardLimit(Math.max(this.origin.stage, this.tallied ? TALLY_STAGE : 1));
	}

	/**
	 * Asks someone to watch. Only one at a time: whoever watched before is let go.
	 * `further`: what they are shown comes after the cards of the job they have.
	 */
	teach(worker: Worker, further = false) {
		this.watcher?.stopWatching();
		// Nobody has to come and tell them about another job any more.
		for (const other of this.workers) if (other === worker || other.visiting === worker) other.turnBack();
		worker.watch(this.limit, further ? worker.jobCards : []);
	}

	/** Whom someone can tell about the job they have: everyone who is not busy learning or teaching already. */
	pupilsOf(worker: Worker): Worker[] {
		const isFree = (one: Worker) =>
			one !== this.watcher && one.visiting === null && this.workers.every(({ visiting }) => visiting !== one);
		if (worker.jobCards.length === 0 || !isFree(worker)) return [];
		return this.workers.filter((one) => one !== worker && isFree(one));
	}

	/** Sends someone to a neighbour to tell them about the job. The neighbour gets a plan of their own, with the same cards. */
	send(worker: Worker, pupil: Worker) {
		worker.callOn(pupil, () => {
			this.give(pupil, worker.jobCards);
		});
	}

	/** Takes up someone's plan to put it right. They wait until it is given back to them. */
	takePlan(worker: Worker): PlanEdit {
		worker.waiting = true;
		return new PlanEdit(worker.jobCards, this.limit, this.earlier.get(worker.id));
	}

	/**
	 * Gives someone their plan back, and returns whether it is another now. Without an `edit`, or
	 * when nothing is different, they go on where they were.
	 */
	returnPlan(worker: Worker, edit: PlanEdit | null): boolean {
		worker.waiting = false;
		if (edit === null || !edit.changed || edit.size === 0) return false;
		this.give(worker, edit.cards);
		return true;
	}

	/** Shows whoever is watching what the hero has just done. */
	show(deed: Deed): ReturnType<Worker["see"]> {
		return this.watcher?.see(deed) ?? null;
	}

	/** Leaves the work that was shown to whoever watched it. False when they have not seen any yet. */
	entrust(worker: Worker): boolean {
		if (worker.seen.length === 0) return false;
		this.give(worker, worker.cards);
		return true;
	}

	/** A new day. */
	dawn() {
		for (const worker of this.workers) worker.dawn();
	}

	/** The parts of the village that are in use, for the save. */
	draw(): Pick<SaveData["village"], "buildings" | "residents" | "plans"> {
		const residents = this.origin.residents.map(
			(resident) => this.workers.find((worker) => worker.id === resident.id)?.draw() ?? resident,
		);
		for (const worker of this.workers) {
			const resident = worker.draw();
			if (resident !== null && !residents.some(({ id }) => id === worker.id)) residents.push(resident);
		}
		return { buildings: this.stores.draw(), residents, plans: [...this.plans.values()] };
	}

	/** Has someone work by these cards, from the first one on. What they worked by before is kept in mind. */
	private give(worker: Worker, cards: readonly Card[]) {
		const [shapes, last] = [this.earlier.get(worker.id) ?? [], worker.jobCards];
		if (last.length > 0) this.earlier.set(worker.id, [...shapes, last].slice(-KEPT_SHAPES));
		const plan: Plan = { id: `plan-${worker.id}`, steps: cards };
		const before = worker.planId;
		worker.begin({ plan, cards });
		if (before !== null && !this.isUsed(before)) this.plans.delete(before);
		this.plans.set(plan.id, plan);
	}

	/** True while someone works by a plan. */
	private isUsed(plan: string): boolean {
		const others = this.origin.residents.filter((resident) => this.workers.every(({ id }) => id !== resident.id));
		return (
			this.workers.some((worker) => worker.planId === plan) || others.some((resident) => resident.task?.plan === plan)
		);
	}
}
