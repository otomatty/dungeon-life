import { describe, expect, it } from "vite-plus/test";
import { playPoint, screenSize, watchScreen } from "../../src/client/screen.ts";
import { isVisible, usePage } from "./page.ts";

// ここはマウスとキーボードの端末。縦に持った指の端末は test/browser/touch/ で試す。
describe("the screen of a desktop browser", () => {
	usePage();

	it("is the size of the window", () => {
		expect(screenSize()).toEqual({ width: window.innerWidth, height: window.innerHeight });
	});

	it("leaves touch points as they are", () => {
		expect(playPoint(30, 70)).toEqual({ x: 30, y: 70 });
	});

	it("does not turn the page", () => {
		watchScreen();
		expect(document.documentElement.classList.contains("is-turned")).toBe(false);
	});

	it("shows the keyboard help and hides the touch controls", () => {
		expect(isVisible("keys")).toBe(true);
		expect(isVisible("dpad")).toBe(false);
		expect(isVisible("touch-action")).toBe(false);
	});
});
