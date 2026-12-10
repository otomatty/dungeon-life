import { playPoint } from "../screen.ts";
import { padDirection } from "./pad.ts";

const MOVE_KEYS: Record<string, readonly [number, number]> = {
	ArrowUp: [0, -1],
	KeyW: [0, -1],
	ArrowDown: [0, 1],
	KeyS: [0, 1],
	ArrowLeft: [-1, 0],
	KeyA: [-1, 0],
	ArrowRight: [1, 0],
	KeyD: [1, 0],
};
const ACTION_KEYS = new Set(["Space", "Enter", "KeyE", "KeyZ"]);
const MAIN_KEYS = new Set(["KeyF"]);

export interface InputElements {
	/** The direction pad shown on phones. Touching it anywhere steers towards that side. */
	pad: HTMLElement;
	/** The large button: talk and the like in town, fight or explore by itself in a dungeon. */
	mainButton: HTMLElement;
	/** The small button, shown in a dungeon: use what is underfoot, or let a turn pass. */
	secondButton: HTMLElement;
}

/** Keyboard on a desktop; a direction pad and a button on a phone. */
export class Input {
	private readonly held = new Set<string>();
	private padX = 0;
	private padZ = 0;
	private padPointer: number | null = null;
	private actionQueued = false;
	private mainQueued = false;
	/** The direction most recently pressed and not yet taken (see `consumeStep`). */
	private stepQueued: { x: number; z: number } | null = null;

	constructor(private readonly elements: InputElements) {
		window.addEventListener("keydown", (event) => {
			// Leave the keys alone while a slider or other form control is being used.
			if (event.target instanceof HTMLInputElement) return;
			const direction = MOVE_KEYS[event.code];
			if (direction !== undefined) {
				if (!event.repeat) this.stepQueued = { x: direction[0], z: direction[1] };
				this.held.add(event.code);
				event.preventDefault();
			} else if (ACTION_KEYS.has(event.code)) {
				if (!event.repeat) this.actionQueued = true;
				event.preventDefault();
			} else if (MAIN_KEYS.has(event.code) && !event.ctrlKey && !event.metaKey) {
				if (!event.repeat) this.mainQueued = true;
				event.preventDefault();
			}
		});
		window.addEventListener("keyup", (event) => {
			this.held.delete(event.code);
		});
		window.addEventListener("blur", () => {
			this.held.clear();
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
			this.mainQueued = true;
			event.preventDefault();
		});
		secondButton.addEventListener("pointerdown", (event) => {
			this.actionQueued = true;
			event.preventDefault();
		});
	}

	/** Movement direction on the ground plane (x = east, z = south), length at most 1. */
	getMove(): { x: number; z: number } {
		let x = this.padX;
		let z = this.padZ;
		for (const code of this.held) {
			const direction = MOVE_KEYS[code];
			if (direction === undefined) continue;
			x += direction[0];
			z += direction[1];
		}
		const length = Math.hypot(x, z);
		return length > 1 ? { x: x / length, z: z / length } : { x, z };
	}

	/** True once per press of the action key (Space) or of the small button. */
	consumeAction(): boolean {
		const queued = this.actionQueued;
		this.actionQueued = false;
		return queued;
	}

	/** True once per press of the large button or of its key (F). */
	consumeMain(): boolean {
		const queued = this.mainQueued;
		this.mainQueued = false;
		return queued;
	}

	/**
	 * The direction of a fresh press of a key or of the pad, once: this is what moves the hero one
	 * tile at a time in a dungeon. Holding the key or the pad does not press again.
	 */
	consumeStep(): { x: number; z: number } | null {
		const step = this.stepQueued;
		this.stepQueued = null;
		return step;
	}

	/** True while the player is steering by hand. */
	get steering(): boolean {
		return this.padX !== 0 || this.padZ !== 0 || this.held.size > 0;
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
		// Touching the pad, or sliding the thumb on to another arrow, counts as a press.
		if ((x !== 0 || z !== 0) && (x !== this.padX || z !== this.padZ)) this.stepQueued = { x, z };
		this.padX = x;
		this.padZ = z;
		// Lights up the arrows being pressed (two of them for a diagonal).
		const { classList } = this.elements.pad;
		classList.toggle("is-up", z < 0);
		classList.toggle("is-down", z > 0);
		classList.toggle("is-left", x < 0);
		classList.toggle("is-right", x > 0);
	}
}
