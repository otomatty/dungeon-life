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
		input.update(0.125, up, up, false);
		expect(input.consume()).toEqual({ kind: "step", facing: "up" });
		input.update(0.125, null, up, false);
		expect(input.consume()).toBeNull();
		input.update(0.1, null, up, false);
		expect(input.consume()).toEqual({ kind: "step", facing: "up" });
		input.update(0.01, null, up, false);
		expect(input.consume()).toEqual({ kind: "step", facing: "up" });
	});

	it("keeps the latest press until the hero is ready, even if released", () => {
		const input = new DungeonStepInput();
		input.update(0.05, up, up, false);
		input.update(0.05, right, right, false);
		input.update(0.05, null, still, false);
		expect(input.consume()).toEqual({ kind: "step", facing: "right" });
		expect(input.consume()).toBeNull();
	});

	it("keeps a queued press ahead of a held direction and restarts the delay on release", () => {
		const input = new DungeonStepInput();
		input.update(0.125, up, right, false);
		input.update(0.25, null, right, false);
		expect(input.consume()).toEqual({ kind: "step", facing: "up" });
		input.update(0.01, null, still, false);
		input.update(0.25, null, right, false);
		expect(input.consume()).toBeNull();
	});

	it("lets Space win over a direction in the same frame and leaves no step behind", () => {
		const input = new DungeonStepInput();
		input.update(0.05, up, up, true);
		expect(input.consume()).toEqual({ kind: "action" });
		expect(input.consume()).toBeNull();
	});

	it("clears the step, the action and the hold delay on a new floor", () => {
		const input = new DungeonStepInput();
		input.update(0.2, up, up, false);
		input.update(0.2, null, up, false);
		input.reset();
		input.update(0.05, null, up, false);
		expect(input.consume()).toBeNull();
	});

	it("keeps a Space pressed during the pause until the hero can move", () => {
		const input = new DungeonStepInput();
		input.update(0.05, null, still, true);
		input.update(0.05, null, still, false);
		input.update(0.05, null, still, false);
		expect(input.consume()).toEqual({ kind: "action" });
		expect(input.consume()).toBeNull();
	});

	it("remembers only one Space press", () => {
		const input = new DungeonStepInput();
		input.update(0.05, null, still, true);
		input.update(0.05, null, still, true);
		expect(input.consume()).toEqual({ kind: "action" });
		expect(input.consume()).toBeNull();
	});

	it("lets the last press win between a direction and Space", () => {
		const input = new DungeonStepInput();
		input.update(0.05, null, still, true);
		input.update(0.05, up, up, false);
		expect(input.consume()).toEqual({ kind: "step", facing: "up" });
		input.update(0.05, right, right, false);
		input.update(0.05, null, still, true);
		expect(input.consume()).toEqual({ kind: "action" });
		expect(input.consume()).toBeNull();
	});

	it("does not replace a remembered Space with a held repeat, and repeats once Space is used", () => {
		const input = new DungeonStepInput();
		input.update(0.05, null, up, true);
		input.update(0.4, null, up, false);
		expect(input.consume()).toEqual({ kind: "action" });
		input.update(0.05, null, up, false);
		expect(input.consume()).toEqual({ kind: "step", facing: "up" });
	});

	it("remembers an item press and returns it once", () => {
		const input = new DungeonStepInput();
		input.pressItem("bread");
		input.update(0.05, null, still, false);
		expect(input.consume()).toEqual({ kind: "item", item: "bread" });
		expect(input.consume()).toBeNull();
	});

	it("lets later presses replace an item, and an item replace earlier presses", () => {
		const input = new DungeonStepInput();
		input.pressItem("bread");
		input.update(0.05, null, still, true);
		expect(input.consume()).toEqual({ kind: "action" });
		input.pressItem("bread");
		input.update(0.05, up, up, false);
		expect(input.consume()).toEqual({ kind: "step", facing: "up" });
		input.update(0.05, null, still, true);
		input.pressItem("potion");
		expect(input.consume()).toEqual({ kind: "item", item: "potion" });
		input.update(0.05, up, up, false);
		input.pressItem("torch");
		expect(input.consume()).toEqual({ kind: "item", item: "torch" });
		expect(input.consume()).toBeNull();
	});

	it("does not replace an item with a held repeat", () => {
		const input = new DungeonStepInput();
		input.update(0.05, null, up, false);
		input.pressItem("recall");
		input.update(0.4, null, up, false);
		expect(input.consume()).toEqual({ kind: "item", item: "recall" });
	});

	it("forgets a remembered Space, item, step and the hold time on reset", () => {
		const input = new DungeonStepInput();
		input.update(0.05, null, still, true);
		input.reset();
		expect(input.consume()).toBeNull();
		input.pressItem("bread");
		input.reset();
		expect(input.consume()).toBeNull();
		input.update(0.05, up, up, false);
		input.reset();
		expect(input.consume()).toBeNull();
		input.update(0.3, null, up, false);
		input.reset();
		input.update(0.1, null, up, false);
		expect(input.consume()).toBeNull();
	});
});
