// The form a plan has in a save: the work a resident has been taught, card by card (#72).
// What may be taught at which stage, and what the cards do, is up to the game.

import { count, either, flag, list, id, nullable, object, oneOf, tileIndex, type Check } from "./checks.ts";

export const WORKS = ["take", "carry", "put", "till", "sow", "water", "reap", "grind", "bake", "sell"] as const;
export type Work = (typeof WORKS)[number];

/** Tiles in a rectangle, from its north-west corner. */
export interface Area {
	tx: number;
	tz: number;
	width: number;
	depth: number;
}

/** One piece of work: with what, how much of it, and where (a building, by its id, or a piece of land). */
export interface WorkStep {
	do: Work;
	item: string | null;
	/** Null: as much as there is. */
	count: number | null;
	at: { building: string } | Area | null;
}

export interface RepeatStep {
	do: "repeat";
	/** Null: for ever. */
	times: number | null;
	steps: readonly Step[];
}

/** What is asked about a building: whether it is full, or how much of something it holds. */
export type Question =
	| { is: "full"; building: string }
	| { is: "atLeast" | "below"; building: string; item: string; count: number };

export interface IfStep {
	do: "if";
	when: Question;
	steps: readonly Step[];
	otherwise: readonly Step[];
}

export type Step = WorkStep | RepeatStep | IfStep;

export interface Plan {
	id: string;
	steps: readonly Step[];
}

/** How far someone has got in one list of steps. */
export interface Mark {
	/** Which step of the list they are at. */
	step: number;
	/** How many times they have been through the whole list already. */
	round: number;
	/** The list is what an `if` does otherwise. */
	otherwise: boolean;
}

/** Someone at work on a plan. */
export interface Task {
	/** The id of the plan. */
	plan: string;
	/** Where they are: one mark for every list they are inside of, from the plan itself inwards. */
	marks: readonly Mark[];
	/** How much of the step they are at is done. */
	done: number;
}

const MAX_STEPS = 100;
const steps: Check<Step[]> = (value) => list(step, MAX_STEPS)(value);

const workStep = object<WorkStep>({
	do: oneOf(WORKS),
	item: nullable(id),
	count: nullable(count),
	at: nullable(
		either(
			object<{ building: string }>({ building: id }),
			object<Area>({ tx: tileIndex, tz: tileIndex, width: tileIndex, depth: tileIndex }),
		),
	),
});
const repeatStep = object<RepeatStep>({ do: oneOf(["repeat"]), times: nullable(count), steps });
const question: Check<Question> = either(
	object<Extract<Question, { is: "full" }>>({ is: oneOf(["full"]), building: id }),
	object<Extract<Question, { item: string }>>({ is: oneOf(["atLeast", "below"]), building: id, item: id, count }),
);
const ifStep = object<IfStep>({ do: oneOf(["if"]), when: question, steps, otherwise: steps });
const step: Check<Step> = either(workStep, either(repeatStep, ifStep));

export const plan = object<Plan>({ id, steps });
export const task = object<Task>({
	plan: id,
	marks: list(object<Mark>({ step: count, round: count, otherwise: flag }), MAX_STEPS),
	done: count,
});
