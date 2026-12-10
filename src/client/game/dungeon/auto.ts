import type { Facing } from "../../../shared/save.ts";
import { isOpen, type Pos } from "./floor.ts";
import { DIRECTIONS, type Mob, type Run } from "./run.ts";

// Playing by itself: one press makes the hero keep fighting, or keep exploring, turn after turn.
// This module chooses the next step and when to stop, without relying on rendering.

/** What the hero does by themselves: fight while a monster is in view, explore otherwise. */
export type AutoMode = "attack" | "explore";

/** Monsters the hero sees right now. A mimic that has not stirred is a chest to all appearances. */
export function enemiesInView(run: Run): Mob[] {
	return run.mobs.filter((mob) => !(mob.kind === "mimic" && !mob.awake) && run.sees(mob.tx, mob.tz));
}

export function autoModeFor(run: Run): AutoMode {
	return enemiesInView(run).length > 0 ? "attack" : "explore";
}

/** Acting by themselves, the hero stops when their health drops below this share of the full amount. */
const AUTO_STOP_HP = 0.3;

export type AutoStopReason = "enemy" | "noEnemies" | "explored" | "unreachable" | "blocked" | "lowHp";

type AutoTurnResult = { acted: true; reason: null } | { acted: false; reason: Exclude<AutoStopReason, "lowHp"> | null };

export class AutoPlay {
	private active: AutoMode | null = null;

	get mode(): AutoMode | null {
		return this.active;
	}

	updateControls(offered: AutoMode, main: boolean, manual: boolean) {
		if (main) this.active = this.active === null ? offered : null;
		if (manual) this.active = null;
	}

	enterFloor() {
		this.active = null;
	}

	/** Uses the mode offered at the start of the frame, before any turn is taken. */
	takeTurn(run: Run, offered: AutoMode): AutoTurnResult {
		const active = this.active;
		if (active === null) return { acted: false, reason: null };
		if (active !== offered) {
			this.active = null;
			return { acted: false, reason: offered === "attack" ? "enemy" : "noEnemies" };
		}
		const facing = nextAutoStep(run, active);
		if (facing !== null && run.step(facing)) return { acted: true, reason: null };
		this.active = null;
		return { acted: false, reason: facing === null ? (active === "explore" ? "explored" : "unreachable") : "blocked" };
	}

	checkHealth(hpBefore: number, hp: number, maxHp: number): "lowHp" | null {
		const low = maxHp * AUTO_STOP_HP;
		if (this.active !== null && hpBefore >= low && hp < low) {
			this.active = null;
			return "lowHp";
		}
		return null;
	}
}

const FACINGS: readonly Facing[] = ["up", "down", "left", "right"];

/**
 * The first step of the shortest way from the hero to the nearest tile that is a goal, walking
 * only over tiles that can be passed. A goal itself need not be passable: stepping into a monster
 * strikes it, stepping into a chest opens it. Null when no goal can be reached.
 */
export function stepTowards(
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
