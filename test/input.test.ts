import { describe, expect, it } from "vite-plus/test";
import { DungeonStepInput } from "../src/client/game/dungeon/stepInput.ts";
import { InputState } from "../src/client/game/inputState.ts";

const up = { x: 0, z: -1 };
const right = { x: 1, z: 0 };
const still = { x: 0, z: 0 };

describe("input state", () => {
	it("consumes a fresh direction once and keeps steering until the key is released", () => {
		const input = new InputState();
		expect(input.keyDown("KeyW", false, false)).toBe(true);
		expect(input.consumeStep()).toEqual(up);
		expect(input.consumeStep()).toBeNull();
		expect(input.keyDown("KeyW", true, false)).toBe(true);
		expect(input.consumeStep()).toBeNull();
		expect(input.getMove()).toEqual(up);
		expect(input.steering).toBe(true);
		input.keyUp("KeyW");
		expect(input.getMove()).toEqual(still);
		expect(input.steering).toBe(false);
	});

	it("normalizes diagonal movement and keeps the latest press even after focus is lost", () => {
		const input = new InputState();
		input.keyDown("ArrowUp", false, false);
		input.keyDown("ArrowRight", false, false);
		expect(input.getMove()).toEqual({ x: 1 / Math.SQRT2, z: -1 / Math.SQRT2 });
		input.blur();
		expect(input.getMove()).toEqual(still);
		expect(input.steering).toBe(false);
		expect(input.consumeStep()).toEqual(right);
	});

	it("reports manual steering even when two held directions cancel each other", () => {
		const input = new InputState();
		input.keyDown("ArrowUp", false, false);
		input.keyDown("ArrowDown", false, false);
		expect(input.getMove()).toEqual(still);
		expect(input.steering).toBe(true);
	});

	it("queues steps on a pad press or direction change, and combines the pad and keys", () => {
		const input = new InputState();
		input.setPadDirection(0, -1);
		expect(input.consumeStep()).toEqual(up);
		input.setPadDirection(0, -1);
		expect(input.consumeStep()).toBeNull();
		input.keyDown("KeyD", false, false);
		expect(input.getMove()).toEqual({ x: 1 / Math.SQRT2, z: -1 / Math.SQRT2 });
		input.blur();
		expect(input.getMove()).toEqual(up);
		expect(input.steering).toBe(true);
		input.setPadDirection(1, 0);
		expect(input.consumeStep()).toEqual(right);
		input.setPadDirection(0, 0);
		expect(input.consumeStep()).toBeNull();
		expect(input.getMove()).toEqual(still);
		expect(input.steering).toBe(false);
	});

	it("consumes the two actions separately and lets browser shortcuts through", () => {
		const input = new InputState();
		expect(input.keyDown("Tab", false, false)).toBe(false);
		expect(input.keyDown("KeyF", false, true)).toBe(false);
		expect(input.consumeMain()).toBe(false);
		expect(input.keyDown("Space", false, false)).toBe(true);
		expect(input.keyDown("KeyF", false, false)).toBe(true);
		expect(input.consumeAction()).toBe(true);
		expect(input.consumeMain()).toBe(true);
		expect(input.keyDown("Space", true, false)).toBe(true);
		expect(input.keyDown("KeyF", true, false)).toBe(true);
		expect(input.consumeAction()).toBe(false);
		expect(input.consumeMain()).toBe(false);
		input.pressAction();
		input.pressMain();
		expect(input.consumeAction()).toBe(true);
		expect(input.consumeMain()).toBe(true);
	});
});

describe("dungeon step input", () => {
	it("steps once on press and then repeats from 0.35 seconds", () => {
		const input = new DungeonStepInput();
		input.update(0.125, up, up);
		expect(input.consumeStep(false)).toBe("up");
		input.update(0.125, null, up);
		expect(input.consumeStep(false)).toBeNull();
		input.update(0.1, null, up);
		expect(input.consumeStep(false)).toBe("up");
		input.update(0.01, null, up);
		expect(input.consumeStep(false)).toBe("up");
	});

	it("keeps the latest press until the hero is ready, even if released", () => {
		const input = new DungeonStepInput();
		input.update(0.05, up, up);
		input.update(0.05, right, right);
		input.update(0.05, null, still);
		expect(input.consumeStep(false)).toBe("right");
		expect(input.consumeStep(false)).toBeNull();
	});

	it("keeps a queued press ahead of a held direction and restarts the delay on release", () => {
		const input = new DungeonStepInput();
		input.update(0.125, up, right);
		input.update(0.25, null, right);
		expect(input.consumeStep(false)).toBe("up");
		input.update(0.01, null, still);
		input.update(0.25, null, right);
		expect(input.consumeStep(false)).toBeNull();
	});

	it("discards a queued step for the small button and clears both the step and delay on a new floor", () => {
		const input = new DungeonStepInput();
		input.update(0.2, up, up);
		expect(input.consumeStep(true)).toBeNull();
		expect(input.consumeStep(false)).toBeNull();
		input.update(0.2, null, up);
		input.reset();
		input.update(0.05, null, up);
		expect(input.consumeStep(false)).toBeNull();
	});
});
