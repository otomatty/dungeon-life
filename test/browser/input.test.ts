import { describe, expect, it } from "vite-plus/test";
import { Input } from "../../src/client/game/input.ts";
import { byId, usePage } from "./page.ts";

/** 画面の部品を本物のページから取り、指で触る端末のように方向パッドを出して、入力を作る。 */
function setup() {
	const pad = byId("dpad", HTMLDivElement);
	pad.style.display = "grid";
	const mainButton = byId("touch-action", HTMLButtonElement);
	const secondButton = byId("touch-second", HTMLButtonElement);
	const input = new Input({ pad, mainButton, secondButton });
	return { pad, mainButton, secondButton, input };
}

/** パッドのまん中から (dx, dy)(半径に対する割合)ずれた位置で起きる、指のイベント。 */
function touch(pad: HTMLElement, type: string, dx: number, dy: number, pointerId = 1): void {
	const box = pad.getBoundingClientRect();
	const radius = pad.offsetWidth / 2;
	pad.dispatchEvent(
		new PointerEvent(type, {
			pointerId,
			bubbles: true,
			clientX: box.left + box.width / 2 + dx * radius,
			clientY: box.top + box.height / 2 + dy * radius,
		}),
	);
}

function lit(pad: HTMLElement): string[] {
	return ["is-up", "is-down", "is-left", "is-right"].filter((name) => pad.classList.contains(name));
}

function key(type: "keydown" | "keyup", code: string, init: KeyboardEventInit = {}): KeyboardEvent {
	const event = new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...init });
	window.dispatchEvent(event);
	return event;
}

describe("the direction pad", () => {
	usePage();

	it("steers towards the side that was touched and lights that arrow", () => {
		const { pad, input } = setup();
		const cases = [
			{ at: [0, -0.8], arrows: ["is-up"], move: { x: 0, z: -1 } },
			{ at: [0, 0.8], arrows: ["is-down"], move: { x: 0, z: 1 } },
			{ at: [-0.8, 0], arrows: ["is-left"], move: { x: -1, z: 0 } },
			{ at: [0.8, 0], arrows: ["is-right"], move: { x: 1, z: 0 } },
		] as const;
		for (const { at, arrows, move } of cases) {
			touch(pad, "pointerdown", at[0], at[1]);
			expect(lit(pad), `${at[0]}, ${at[1]}`).toEqual(arrows);
			expect(input.getMove()).toEqual(move);
			expect(input.steering).toBe(true);
			touch(pad, "pointerup", at[0], at[1]);
			expect(lit(pad)).toEqual([]);
		}
	});

	it("lights two arrows for a diagonal", () => {
		const { pad, input } = setup();
		touch(pad, "pointerdown", 0.6, -0.6);
		expect(lit(pad)).toEqual(["is-up", "is-right"]);
		const move = input.getMove();
		expect(move.x).toBeCloseTo(Math.SQRT1_2, 2);
		expect(move.z).toBeCloseTo(-Math.SQRT1_2, 2);
	});

	it("counts a touch as one step, not as one per frame", () => {
		const { pad, input } = setup();
		touch(pad, "pointerdown", 0, -0.8);
		expect(input.consumeStep()).toEqual({ x: 0, z: -1 });
		expect(input.consumeStep()).toBeNull();
		touch(pad, "pointermove", 0, -0.7);
		expect(input.consumeStep()).toBeNull();
	});

	it("steps again when the thumb slides on to another arrow", () => {
		const { pad, input } = setup();
		touch(pad, "pointerdown", 0, -0.8);
		input.consumeStep();
		touch(pad, "pointermove", 0.8, 0);
		expect(lit(pad)).toEqual(["is-right"]);
		expect(input.consumeStep()).toEqual({ x: 1, z: 0 });
	});

	it("stands still when the touch is in the middle", () => {
		const { pad, input } = setup();
		touch(pad, "pointerdown", 0.05, -0.05);
		expect(lit(pad)).toEqual([]);
		expect(input.getMove()).toEqual({ x: 0, z: 0 });
		expect(input.steering).toBe(false);
		expect(input.consumeStep()).toBeNull();
	});

	it("stops when the finger is lifted or the touch is cancelled", () => {
		const { pad, input } = setup();
		touch(pad, "pointerdown", 0, 0.8);
		touch(pad, "pointerup", 0, 0.8);
		expect(input.getMove()).toEqual({ x: 0, z: 0 });
		expect(input.steering).toBe(false);
		touch(pad, "pointerdown", 0, 0.8);
		touch(pad, "pointercancel", 0, 0.8);
		expect(input.getMove()).toEqual({ x: 0, z: 0 });
		expect(lit(pad)).toEqual([]);
	});

	it("follows only the first finger", () => {
		const { pad, input } = setup();
		touch(pad, "pointerdown", 0, -0.8, 1);
		touch(pad, "pointerdown", 0, 0.8, 2);
		touch(pad, "pointermove", -0.8, 0, 2);
		expect(lit(pad)).toEqual(["is-up"]);
		touch(pad, "pointerup", 0, 0.8, 2);
		expect(input.getMove()).toEqual({ x: 0, z: -1 });
		touch(pad, "pointerup", 0, -0.8, 1);
		expect(input.getMove()).toEqual({ x: 0, z: 0 });
	});

	it("takes a new touch once the first finger has gone", () => {
		const { pad, input } = setup();
		touch(pad, "pointerdown", 0, -0.8, 1);
		touch(pad, "pointerup", 0, -0.8, 1);
		touch(pad, "pointerdown", 0.8, 0, 1);
		expect(input.getMove()).toEqual({ x: 1, z: 0 });
	});
});

describe("the buttons", () => {
	usePage();

	it("queues a press of the large button once", () => {
		const { mainButton, input } = setup();
		expect(input.consumeMain()).toBe(false);
		const press = new PointerEvent("pointerdown", { bubbles: true, cancelable: true });
		mainButton.dispatchEvent(press);
		expect(press.defaultPrevented).toBe(true);
		expect(input.consumeMain()).toBe(true);
		expect(input.consumeMain()).toBe(false);
		expect(input.consumeAction()).toBe(false);
	});

	it("queues a press of the small button as the action", () => {
		const { secondButton, input } = setup();
		secondButton.hidden = false;
		const press = new PointerEvent("pointerdown", { bubbles: true, cancelable: true });
		secondButton.dispatchEvent(press);
		expect(press.defaultPrevented).toBe(true);
		expect(input.consumeAction()).toBe(true);
		expect(input.consumeAction()).toBe(false);
		expect(input.consumeMain()).toBe(false);
	});
});

describe("the keyboard", () => {
	usePage();

	it("steps once for each fresh press of a movement key and keeps walking while it is held", () => {
		const { input } = setup();
		key("keydown", "ArrowLeft");
		expect(input.consumeStep()).toEqual({ x: -1, z: 0 });
		expect(input.getMove()).toEqual({ x: -1, z: 0 });
		key("keydown", "ArrowLeft", { repeat: true });
		expect(input.consumeStep()).toBeNull();
		expect(input.steering).toBe(true);
		key("keyup", "ArrowLeft");
		expect(input.getMove()).toEqual({ x: 0, z: 0 });
		expect(input.steering).toBe(false);
	});

	it("moves with the arrow keys and with WASD", () => {
		const { input } = setup();
		for (const [code, move] of [
			["KeyW", { x: 0, z: -1 }],
			["KeyS", { x: 0, z: 1 }],
			["KeyA", { x: -1, z: 0 }],
			["KeyD", { x: 1, z: 0 }],
			["ArrowUp", { x: 0, z: -1 }],
			["ArrowDown", { x: 0, z: 1 }],
			["ArrowRight", { x: 1, z: 0 }],
		] as const) {
			key("keydown", code);
			expect(input.getMove(), code).toEqual(move);
			key("keyup", code);
		}
	});

	it("keeps a diagonal at full speed, not faster", () => {
		const { input } = setup();
		key("keydown", "KeyW");
		key("keydown", "KeyD");
		expect(Math.hypot(input.getMove().x, input.getMove().z)).toBeCloseTo(1, 5);
	});

	it("presses the action with Space, Enter, E and Z, and the large button with F", () => {
		const { input } = setup();
		for (const code of ["Space", "Enter", "KeyE", "KeyZ"]) {
			key("keydown", code);
			expect(input.consumeAction(), code).toBe(true);
			expect(input.consumeAction()).toBe(false);
		}
		key("keydown", "KeyF");
		expect(input.consumeMain()).toBe(true);
	});

	it("does not repeat an action while the key is held", () => {
		const { input } = setup();
		key("keydown", "Space", { repeat: true });
		key("keydown", "KeyF", { repeat: true });
		expect(input.consumeAction()).toBe(false);
		expect(input.consumeMain()).toBe(false);
	});

	it("keeps the browser's own shortcuts: Ctrl+F is not the large button", () => {
		const { input } = setup();
		const event = key("keydown", "KeyF", { ctrlKey: true });
		expect(event.defaultPrevented).toBe(false);
		expect(input.consumeMain()).toBe(false);
	});

	it("takes over the keys it uses and leaves the others alone", () => {
		setup();
		expect(key("keydown", "Space").defaultPrevented).toBe(true);
		expect(key("keydown", "KeyQ").defaultPrevented).toBe(false);
	});

	it("lets go of held keys when the window loses focus", () => {
		const { input } = setup();
		key("keydown", "KeyW");
		window.dispatchEvent(new Event("blur"));
		expect(input.steering).toBe(false);
		expect(input.getMove()).toEqual({ x: 0, z: 0 });
	});

	it("leaves the keys alone while a slider is being used", () => {
		const { input } = setup();
		const slider = document.createElement("input");
		slider.type = "range";
		document.body.append(slider);
		const event = new KeyboardEvent("keydown", { code: "ArrowLeft", bubbles: true, cancelable: true });
		slider.dispatchEvent(event);
		expect(event.defaultPrevented).toBe(false);
		expect(input.steering).toBe(false);
		expect(input.consumeStep()).toBeNull();
		const space = new KeyboardEvent("keydown", { code: "Space", bubbles: true, cancelable: true });
		slider.dispatchEvent(space);
		expect(input.consumeAction()).toBe(false);
	});
});
