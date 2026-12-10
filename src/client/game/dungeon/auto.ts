import type { Facing } from "../../../shared/save.ts";
import { isOpen, type Pos } from "./floor.ts";
import { DIRECTIONS, type Mob, type Run } from "./run.ts";

// Playing by itself: one press makes the hero keep fighting, or keep exploring, turn after turn.
// This module only chooses the next step. It has no rendering dependencies, so it can be unit-tested.

/** What the hero does by themselves: fight while a monster is in view, explore otherwise. */
export type AutoMode = "attack" | "explore";

/** Monsters the hero sees right now. A mimic that has not stirred is a chest to all appearances. */
export function enemiesInView(run: Run): Mob[] {
	return run.mobs.filter((mob) => !(mob.kind === "mimic" && !mob.awake) && run.sees(mob.tx, mob.tz));
}

export function autoModeFor(run: Run): AutoMode {
	return enemiesInView(run).length > 0 ? "attack" : "explore";
}

const FACINGS: readonly Facing[] = ["up", "down", "left", "right"];

/**
 * The first step of the shortest way from the hero to the nearest tile that is a goal, walking
 * only over tiles that can be passed. A goal itself need not be passable: stepping into a monster
 * strikes it, stepping into a chest opens it. Null when no goal can be reached.
 */
function stepTowards(
	run: Run,
	isGoal: (tx: number, tz: number) => boolean,
	passable: (tx: number, tz: number) => boolean,
): Facing | null {
	const { plan, hero } = run;
	const key = (pos: Pos) => pos.tz * plan.width + pos.tx;
	// For every tile reached: which way the hero set off to get there.
	const firstStep = new Map<number, Facing | null>([[key(hero), null]]);
	const queue: Pos[] = [{ tx: hero.tx, tz: hero.tz }];
	for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
		for (const facing of FACINGS) {
			const offset = DIRECTIONS[facing];
			const pos = { tx: next.tx + offset.tx, tz: next.tz + offset.tz };
			if (firstStep.has(key(pos))) continue;
			const setOff = firstStep.get(key(next)) ?? facing;
			if (isGoal(pos.tx, pos.tz)) return setOff;
			if (!passable(pos.tx, pos.tz)) continue;
			firstStep.set(key(pos), setOff);
			queue.push(pos);
		}
	}
	return null;
}

/**
 * Which way the hero should step next, or null when there is nothing (more) to do:
 * no monster can be reached, or the whole floor is known and the hero stands on the way on.
 *
 * - attack: towards the nearest monster in view; the last step is the blow.
 * - explore: towards the nearest chest that is still shut or the nearest tile not yet seen;
 *   when nothing is left, to the stairs (or the gate home), where the hero stops.
 */
export function nextAutoStep(run: Run, mode: AutoMode): Facing | null {
	const { plan, hero } = run;
	const seen = (tx: number, tz: number) => run.seen[tz * plan.width + tx] === true;
	const sleepingMimic = (tx: number, tz: number) => {
		const mob = run.mobAt(tx, tz);
		return mob !== undefined && mob.kind === "mimic" && !mob.awake;
	};
	/** Floor that nothing stands on, as far as the player can tell. */
	const clear = (tx: number, tz: number) =>
		isOpen(plan, tx, tz) && run.chestAt(tx, tz) === undefined && !sleepingMimic(tx, tz);

	if (mode === "attack") {
		const enemies = enemiesInView(run);
		const isEnemy = (tx: number, tz: number) => enemies.some((mob) => mob.tx === tx && mob.tz === tz);
		// Other monsters stand in the way; the hero goes round them.
		return stepTowards(run, isEnemy, (tx, tz) => clear(tx, tz) && run.mobAt(tx, tz) === undefined);
	}

	const worthALook = (tx: number, tz: number) => {
		if (!isOpen(plan, tx, tz)) return false;
		if (!seen(tx, tz)) return true;
		const chest = run.chestAt(tx, tz);
		return (chest !== undefined && !chest.opened) || sleepingMimic(tx, tz);
	};
	const step = stepTowards(run, worthALook, clear);
	if (step !== null) return step;
	// Everything has been seen: wait at the way on, and leave the decision to go to the player.
	const wayOn = run.gate ?? (run.stairsOpen ? plan.stairs : null);
	if (wayOn === null || (wayOn.tx === hero.tx && wayOn.tz === hero.tz)) return null;
	return stepTowards(run, (tx, tz) => tx === wayOn.tx && tz === wayOn.tz, clear);
}
