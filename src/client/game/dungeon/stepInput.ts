import type { Facing } from "../../../shared/save.ts";
import { facingTowards } from "../wander.ts";
import type { ItemKind } from "./content.ts";

/** Holding a direction starts to repeat the step after this long, as a held key does when typing. */
const HOLD_DELAY_SECONDS = 0.35;

interface Direction {
	x: number;
	z: number;
}

export type DungeonCommand = { kind: "step"; facing: Facing } | { kind: "action" } | { kind: "item"; item: ItemKind };

/**
 * Remembers the player's press until the hero can take a turn. A press made during the wait after a
 * turn, or while the hero is still gliding, is kept for the next frame in which they can move.
 * Only the last press is kept: a new one replaces the one before it, and that last press is the next turn.
 *
 * Items are treated like the small button. (a) They were lost in the same wait, and a potion pressed
 * in a hurry that does nothing is worse than a lost Space. (b) The wait is 0.14 seconds of game time
 * at most, so a remembered item is unlikely to be used in a different situation: pressing another key
 * replaces it, and a new floor or a return to town discards it. (c) One rule, "the last press is the
 * next turn", covers everything.
 */
export class DungeonStepInput {
	private pending: DungeonCommand | null = null;
	private holdSeconds = 0;

	/** Call every frame. In the same frame the small button wins over a direction. */
	update(deltaSec: number, pressed: Direction | null, held: Direction, action: boolean) {
		const holding = Math.hypot(held.x, held.z) > 0.5;
		if (pressed !== null) {
			this.pending = { kind: "step", facing: facingTowards(pressed.x, pressed.z) };
			this.holdSeconds = 0;
		}
		if (action) this.pending = { kind: "action" };
		this.holdSeconds = holding ? this.holdSeconds + deltaSec : 0;
		if (holding && this.holdSeconds >= HOLD_DELAY_SECONDS) {
			this.pending ??= { kind: "step", facing: facingTowards(held.x, held.z) };
		}
	}

	pressItem(item: ItemKind) {
		this.pending = { kind: "item", item };
	}

	/** Called when the hero can take a turn. Returns the remembered press, once. */
	consume(): DungeonCommand | null {
		const command = this.pending;
		this.pending = null;
		return command;
	}

	reset() {
		this.pending = null;
		this.holdSeconds = 0;
	}
}
