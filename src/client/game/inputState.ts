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

export class InputState {
	private readonly held = new Set<string>();
	private padX = 0;
	private padZ = 0;
	private actionQueued = false;
	private mainQueued = false;
	private stepQueued: { x: number; z: number } | null = null;

	/** Returns whether the browser's default action should be suppressed. */
	keyDown(code: string, repeat: boolean, shortcut: boolean): boolean {
		const direction = MOVE_KEYS[code];
		if (direction !== undefined) {
			if (!repeat) this.stepQueued = { x: direction[0], z: direction[1] };
			this.held.add(code);
		} else if (ACTION_KEYS.has(code)) {
			if (!repeat) this.pressAction();
		} else if (MAIN_KEYS.has(code) && !shortcut) {
			if (!repeat) this.pressMain();
		} else return false;
		return true;
	}

	keyUp(code: string) {
		this.held.delete(code);
	}

	blur() {
		this.held.clear();
	}

	pressAction() {
		this.actionQueued = true;
	}

	pressMain() {
		this.mainQueued = true;
	}

	setPadDirection(x: number, z: number) {
		// Touching the pad, or sliding the thumb on to another arrow, counts as a press.
		if ((x !== 0 || z !== 0) && (x !== this.padX || z !== this.padZ)) this.stepQueued = { x, z };
		this.padX = x;
		this.padZ = z;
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
}
