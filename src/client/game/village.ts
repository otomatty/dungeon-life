// The people of the village at work, and what they share: stores and plans (docs/plan.md).
// This module has no rendering dependencies, so it can be unit-tested.

import type { Plan } from "../../shared/plan.ts";
import type { SaveData } from "../../shared/save.ts";
import { cardLimit, cardsOf, type Deed } from "./cards.ts";
import type { Farm } from "./farm.ts";
import { Stores } from "./stores.ts";
import type { Wanderer } from "./wander.ts";
import { Worker } from "./worker.ts";

/** Who can be taught a job. One to begin with; the others follow with the next step of #72. */
export const TEACHABLE: readonly string[] = ["youngMan"];

export class Village {
	readonly stores: Stores;
	readonly workers: Worker[] = [];
	private readonly plans: Map<string, Plan>;

	/** `origin`: the village as the save tells of it. What is not in use yet is handed back as it was. */
	constructor(
		private readonly origin: SaveData["village"],
		private readonly farm: Farm,
	) {
		this.stores = new Stores(origin.buildings);
		this.plans = new Map(origin.plans.map((plan) => [plan.id, plan]));
	}

	/** Lets someone learn a job, or go on with the one they had. `stroller`: what they do otherwise. */
	addWorker(id: string, stroller: Wanderer): Worker {
		const saved = this.origin.residents.find((resident) => resident.id === id) ?? null;
		const worker = new Worker(id, { farm: this.farm, stores: this.stores }, stroller, saved);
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

	/** Asks someone to watch. Only one at a time: whoever watched before is let go. */
	teach(worker: Worker) {
		this.watcher?.stopWatching();
		worker.watch(cardLimit(this.origin.stage));
	}

	/** Shows whoever is watching what the hero has just done. */
	show(deed: Deed): ReturnType<Worker["see"]> {
		return this.watcher?.see(deed) ?? null;
	}

	/** Leaves the work that was shown to whoever watched it. False when they have not seen any yet. */
	entrust(worker: Worker): boolean {
		const { cards } = worker;
		if (worker.condition !== "watching" || cards.length === 0) return false;
		const plan: Plan = { id: `plan-${worker.id}`, steps: [...cards] };
		const before = worker.planId;
		worker.begin({ plan, cards: [...cards] });
		if (before !== null && !this.isUsed(before)) this.plans.delete(before);
		this.plans.set(plan.id, plan);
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

	/** True while someone works by a plan. */
	private isUsed(plan: string): boolean {
		const others = this.origin.residents.filter((resident) => this.workers.every(({ id }) => id !== resident.id));
		return (
			this.workers.some((worker) => worker.planId === plan) || others.some((resident) => resident.task?.plan === plan)
		);
	}
}
