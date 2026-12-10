import { padDirection } from "../src/client/game/pad.ts";
import { playArea, toPlayArea } from "../src/client/game/turn.ts";
import { describe, expect, it } from "vite-plus/test";
import {
	CAMERA_KEYS,
	CAMERA_LIMITS,
	CAMERA_PRESETS,
	cameraOffset,
	clampCamera,
	DEFAULT_CAMERA,
	describeCamera,
	parseCamera,
} from "../src/client/game/camera.ts";

describe("camera settings", () => {
	it("keeps every preset inside the slider limits, for both screen shapes", () => {
		for (const preset of CAMERA_PRESETS) {
			for (const settings of [preset.settings.landscape, preset.settings.portrait]) {
				expect(clampCamera(settings), preset.id).toEqual(settings);
			}
		}
	});

	it("clamps out-of-range values and snaps them to the slider step", () => {
		const clamped = clampCamera({ pitch: 200, distance: -3, fov: 26.4, blur: 2.26, focusRange: 5.5 });
		expect(clamped).toEqual({
			pitch: CAMERA_LIMITS.pitch.max,
			distance: CAMERA_LIMITS.distance.min,
			fov: 26,
			blur: 2.3,
			focusRange: 5.5,
		});
	});

	it("places the camera above and to the south of the point it looks at", () => {
		const offset = cameraOffset({ ...DEFAULT_CAMERA.landscape, pitch: 30, distance: 10 });
		expect(offset.y).toBeCloseTo(5);
		expect(offset.z).toBeCloseTo(8.66, 2);
	});

	it("reads stored settings and rejects incomplete ones", () => {
		expect(parseCamera({ ...DEFAULT_CAMERA.portrait, extra: 1 })).toEqual(DEFAULT_CAMERA.portrait);
		expect(parseCamera({ pitch: 40 })).toBeNull();
		expect(parseCamera({ ...DEFAULT_CAMERA.portrait, fov: "wide" })).toBeNull();
		expect(parseCamera(null)).toBeNull();
	});

	it("describes a setting with every value", () => {
		const text = describeCamera(DEFAULT_CAMERA.landscape, "landscape");
		expect(text).toContain("横画面");
		for (const key of CAMERA_KEYS) expect(text).toContain(String(DEFAULT_CAMERA.landscape[key]));
	});

	it("labels the portrait settings with their screen orientation", () => {
		const settings = DEFAULT_CAMERA.portrait;
		const text = describeCamera(settings, "portrait");
		expect(text).toMatch(/^縦画面/u);
		for (const key of CAMERA_KEYS) expect(text).toContain(String(settings[key]));
	});
});

describe("a phone held upright", () => {
	const phone = { width: 390, height: 844 };

	it("gives the game the long side as its width", () => {
		expect(playArea(phone, true)).toEqual({ width: 844, height: 390 });
		expect(playArea(phone, false)).toEqual(phone);
	});

	it("maps touches into the turned game", () => {
		// The top right corner of the screen is the top left corner of the game.
		expect(toPlayArea(390, 0, phone, true)).toEqual({ x: 0, y: 0 });
		// The bottom left corner of the screen is the bottom right corner of the game.
		expect(toPlayArea(0, 844, phone, true)).toEqual({ x: 844, y: 390 });
		// Dragging down the screen moves right in the game.
		expect(toPlayArea(100, 500, phone, true).x - toPlayArea(100, 400, phone, true).x).toBe(100);
		expect(toPlayArea(12, 34, phone, false)).toEqual({ x: 12, y: 34 });
	});
});

describe("the direction pad on phones", () => {
	it("stands still near the middle", () => {
		expect(padDirection(0.1, -0.1)).toEqual({ x: 0, z: 0 });
	});

	it("points to the nearest of eight directions at full speed", () => {
		expect(padDirection(0, -0.9)).toEqual({ x: 0, z: -1 });
		expect(padDirection(0.8, 0.1)).toEqual({ x: 1, z: 0 });
		expect(padDirection(-0.5, 0.05)).toEqual({ x: -1, z: 0 });
		const diagonal = padDirection(0.6, 0.6);
		expect(diagonal.x).toBeCloseTo(Math.SQRT1_2, 2);
		expect(diagonal.z).toBeCloseTo(Math.SQRT1_2, 2);
	});
});
