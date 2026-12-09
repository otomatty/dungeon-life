import { playArea, toPlayArea, type Size } from "./game/turn.ts";

// Knows whether the page is drawn turned (see game/turn.ts) and tells the stylesheet about it.

/** A touch screen that is taller than it is wide: a phone or tablet held upright. */
const upright = window.matchMedia("(orientation: portrait) and (pointer: coarse)");

const realScreen = (): Size => ({ width: window.innerWidth, height: window.innerHeight });

/** The size of the game on screen, in CSS pixels: the long side is the width on a phone. */
export function screenSize(): Size {
	return playArea(realScreen(), upright.matches);
}

/** Converts a point of the real screen (where a finger is, where an element was measured) into the game's own coordinates. */
export function playPoint(clientX: number, clientY: number): { x: number; y: number } {
	return toPlayArea(clientX, clientY, realScreen(), upright.matches);
}

/** Keeps the page turned the right way, and calls back whenever that changes. */
export function watchScreen(onChange: () => void = () => {}) {
	const apply = () => document.documentElement.classList.toggle("is-turned", upright.matches);
	apply();
	upright.addEventListener("change", () => {
		apply();
		onChange();
	});
}
