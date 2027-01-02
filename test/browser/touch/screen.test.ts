import { describe, expect, it } from "vite-plus/test";
import { Input } from "../../../src/client/game/input.ts";
import { playPoint, screenSize, watchScreen } from "../../../src/client/screen.ts";
import { Ui } from "../../../src/client/ui.ts";
import { byId, isVisible, usePage } from "../page.ts";

// このテストは、指で触る端末を縦に持った画面(幅が高さより小さい)として動く。
describe("a touch screen held upright", () => {
	usePage();

	it("is taller than it is wide, as the test needs", () => {
		expect(window.matchMedia("(orientation: portrait) and (pointer: coarse)").matches).toBe(true);
	});

	it("turns the page", () => {
		expect(document.documentElement.classList.contains("is-turned")).toBe(false);
		watchScreen();
		expect(document.documentElement.classList.contains("is-turned")).toBe(true);
	});

	it("swaps the sides of the game's size", () => {
		expect(screenSize()).toEqual({ width: window.innerHeight, height: window.innerWidth });
	});

	it("turns touch points a quarter clockwise", () => {
		expect(playPoint(30, 70)).toEqual({ x: 70, y: window.innerWidth - 30 });
		// 実際の画面の右上の角が、ゲームの左上の角。
		expect(playPoint(window.innerWidth, 0)).toEqual({ x: 0, y: 0 });
	});

	it("shows the touch controls instead of the keyboard help", () => {
		expect(isVisible("dpad")).toBe(true);
		expect(isVisible("touch-action")).toBe(true);
		expect(isVisible("keys")).toBe(false);
	});

	it("keeps the large button inside the turned screen", () => {
		watchScreen();
		const ui = new Ui();
		expect(ui.mainButton).toBe(byId("touch-action", HTMLButtonElement));
		const box = byId("touch-action", HTMLButtonElement).getBoundingClientRect();
		expect(box.width).toBeGreaterThan(0);
		expect(box.left).toBeGreaterThanOrEqual(0);
		expect(box.right).toBeLessThanOrEqual(window.innerWidth);
		expect(box.top).toBeGreaterThanOrEqual(0);
		expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
	});

	it("makes the answers of a talk and the word of those who stopped large enough for a finger", () => {
		watchScreen();
		const ui = new Ui();
		ui.startDialogue({
			speaker: "若者",
			lines: ["どうする？"],
			choices: ["これでお願い", "もう少し見ていて", "はじめから見せる", "やっぱり、いいよ"].map((label) => ({
				label,
				choose: () => null,
			})),
		});
		ui.advanceDialogue();
		ui.setStopped(1);
		const pad = byId("dpad", HTMLDivElement).getBoundingClientRect();
		const large = byId("touch-action", HTMLButtonElement).getBoundingClientRect();
		const buttons = [...document.querySelectorAll("#dialogue-choices button"), ui.stoppedButton];
		expect(buttons).toHaveLength(5);
		for (const button of buttons) {
			const box = button.getBoundingClientRect();
			const name = button.textContent;
			expect(Math.min(box.width, box.height), name).toBeGreaterThanOrEqual(44);
			expect(box.left, name).toBeGreaterThanOrEqual(0);
			expect(box.right, name).toBeLessThanOrEqual(window.innerWidth);
			// 回した画面では、縦が横になる。方向パッドと大きいボタンに重ならない。
			for (const other of [pad, large]) {
				const apart =
					box.bottom <= other.top || box.top >= other.bottom || box.right <= other.left || box.left >= other.right;
				expect(apart, name).toBe(true);
			}
		}
	});

	it("steers the right way when the arrows are touched on the turned page", () => {
		watchScreen();
		const pad = byId("dpad", HTMLDivElement);
		const input = new Input({
			pad,
			mainButton: byId("touch-action", HTMLButtonElement),
			secondButton: byId("touch-second", HTMLButtonElement),
		});
		const cases = [
			{ arrow: "is-up", move: { x: 0, z: -1 } },
			{ arrow: "is-down", move: { x: 0, z: 1 } },
			{ arrow: "is-left", move: { x: -1, z: 0 } },
			{ arrow: "is-right", move: { x: 1, z: 0 } },
		] as const;
		for (const { arrow, move } of cases) {
			const target = pad.querySelector(`i.${arrow}`);
			if (target === null) throw new Error(`矢印 ${arrow} がありません。`);
			const box = target.getBoundingClientRect();
			const at = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2, pointerId: 1, bubbles: true };
			pad.dispatchEvent(new PointerEvent("pointerdown", at));
			expect(input.getMove(), arrow).toEqual(move);
			expect(pad.classList.contains(arrow), arrow).toBe(true);
			pad.dispatchEvent(new PointerEvent("pointerup", at));
			expect(input.getMove()).toEqual({ x: 0, z: 0 });
		}
	});
});
