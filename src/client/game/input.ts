import { playPoint } from "../screen.ts";
import { padDirection } from "./pad.ts";

import { InputState } from "./inputState.ts";

export interface InputElements {
	/** The direction pad shown on phones. Touching it anywhere steers towards that side. */
	pad: HTMLElement;
	/** The large button: talk and the like in town, fight or explore by itself in a dungeon. */
	mainButton: HTMLElement;
	/** The small button, shown in a dungeon: use what is underfoot, or let a turn pass. */
	secondButton: HTMLElement;
}

/** Keyboard on a desktop; a direction pad and a button on a phone. */
export class Input extends InputState {
	private padPointer: number | null = null;

	constructor(private readonly elements: InputElements) {
		super();
		window.addEventListener("keydown", (event) => {
			// Leave the keys alone while a slider or other form control is being used.
			if (event.target instanceof HTMLInputElement) return;
			if (this.keyDown(event.code, event.repeat, event.ctrlKey || event.metaKey)) event.preventDefault();
		});
		window.addEventListener("keyup", (event) => {
			this.keyUp(event.code);
		});
		window.addEventListener("blur", () => {
			this.blur();
		});

		const { pad, mainButton, secondButton } = elements;
		pad.addEventListener("pointerdown", (event) => {
			if (this.padPointer !== null) return;
			this.padPointer = event.pointerId;
			pad.setPointerCapture(event.pointerId);
			this.steer(event);
		});
		pad.addEventListener("pointermove", (event) => {
			if (event.pointerId === this.padPointer) this.steer(event);
		});
		const release = (event: PointerEvent) => {
			if (event.pointerId !== this.padPointer) return;
			this.padPointer = null;
			this.setPad(0, 0);
		};
		pad.addEventListener("pointerup", release);
		pad.addEventListener("pointercancel", release);
		mainButton.addEventListener("pointerdown", (event) => {
			this.pressMain();
			event.preventDefault();
		});
		secondButton.addEventListener("pointerdown", (event) => {
			this.pressAction();
			event.preventDefault();
		});
	}

	/** Points the pad towards where the finger is, measured from the middle of the pad. */
	private steer(event: PointerEvent) {
		const { pad } = this.elements;
		const box = pad.getBoundingClientRect();
		// Both points go through the same conversion, so this also works while the page is drawn turned.
		const middle = playPoint(box.left + box.width / 2, box.top + box.height / 2);
		const finger = playPoint(event.clientX, event.clientY);
		const radius = pad.offsetWidth / 2;
		const { x, z } = padDirection((finger.x - middle.x) / radius, (finger.y - middle.y) / radius);
		this.setPad(x, z);
	}

	private setPad(x: number, z: number) {
		this.setPadDirection(x, z);
		// Lights up the arrows being pressed (two of them for a diagonal).
		const { classList } = this.elements.pad;
		classList.toggle("is-up", z < 0);
		classList.toggle("is-down", z > 0);
		classList.toggle("is-left", x < 0);
		classList.toggle("is-right", x > 0);
	}
}
