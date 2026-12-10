// The direction pad shown on phones: a cross of four arrows under the left thumb.
// This module has no rendering dependencies, so it can be unit-tested.

/** Touches closer to the middle of the pad than this (as a share of its radius) mean "stand still". */
const DEAD_ZONE = 0.22;

export interface PadDirection {
	/** East is positive. */
	x: number;
	/** South is positive. */
	z: number;
}

const NONE: PadDirection = { x: 0, z: 0 };

const round = (value: number) => Math.round(value * 1000) / 1000;

/**
 * Which way a touch on the pad points. `dx` and `dy` are the offset of the touch from the middle
 * of the pad, as a share of its radius (y grows downwards). The result is one of the eight
 * compass directions with length 1, so the hero always walks at full speed, or no direction.
 */
export function padDirection(dx: number, dy: number): PadDirection {
	if (Math.hypot(dx, dy) < DEAD_ZONE) return NONE;
	// Round the angle to the nearest eighth of a turn.
	const step = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
	const angle = step * (Math.PI / 4);
	return { x: round(Math.cos(angle)), z: round(Math.sin(angle)) };
}
