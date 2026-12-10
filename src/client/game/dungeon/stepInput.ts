import type { Facing } from "../../../shared/save.ts";
import { facingTowards } from "../wander.ts";

/** Holding a direction starts to repeat the step after this long, as a held key does when typing. */
const HOLD_DELAY_SECONDS = 0.35;

interface Direction {
	x: number;
	z: number;
}

export class DungeonStepInput {
	private pendingStep: Facing | null = null;
	private holdSeconds = 0;

	update(deltaSec: number, pressed: Direction | null, held: Direction) {
		const holding = Math.hypot(held.x, held.z) > 0.5;
		if (pressed !== null) {
			this.pendingStep = facingTowards(pressed.x, pressed.z);
			this.holdSeconds = 0;
		}
		this.holdSeconds = holding ? this.holdSeconds + deltaSec : 0;
		if (holding && this.holdSeconds >= HOLD_DELAY_SECONDS) this.pendingStep ??= facingTowards(held.x, held.z);
	}

	/** Called when the hero can take a turn. A small-button action takes priority over the step. */
	consumeStep(action: boolean): Facing | null {
		const step = this.pendingStep;
		this.pendingStep = null;
		return action ? null : step;
	}

	reset() {
		this.pendingStep = null;
		this.holdSeconds = 0;
	}
}
