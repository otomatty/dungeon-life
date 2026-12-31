// The time of day in the village. Time does not flow yet (#27): the player only chooses between day and night.
// This module has no rendering dependencies, so it can be unit-tested.

export type TimeOfDay = "day" | "night";

/** What the clock shows, in minutes from midnight, once the player has made it day or night. */
export const MINUTE_OF: Readonly<Record<TimeOfDay, number>> = { day: 8 * 60, night: 20 * 60 };

/** It is day from six in the morning until six in the evening. */
export function timeOfDayAt(minute: number): TimeOfDay {
	return minute >= 6 * 60 && minute < 18 * 60 ? "day" : "night";
}
