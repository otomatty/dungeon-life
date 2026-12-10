import { describe, expect, it, vi } from "vite-plus/test";
import { CameraPanel, type CameraHost } from "../../src/client/cameraPanel.ts";
import {
	CAMERA_PRESETS,
	DEFAULT_CAMERA,
	describeCamera,
	type CameraPreset,
	type CameraSettings,
	type Orientation,
} from "../../src/client/game/camera.ts";
import { byId, usePage } from "./page.ts";

const STORAGE_KEY = "dungeon-life:camera:v2";
const OLD_STORAGE_KEY = "pixel-diorama:camera:v2";

/** ゲームの代わりに、カメラの設定を覚えておくだけの相手。 */
function fakeHost(orientation: Orientation = "landscape") {
	const settings: Record<Orientation, CameraSettings> = { ...DEFAULT_CAMERA };
	const calls: [Orientation, CameraSettings][] = [];
	const host: CameraHost = {
		orientation,
		getCamera: () => settings[orientation],
		setCamera: (which, next) => {
			settings[which] = next;
			calls.push([which, next]);
		},
	};
	return { host, settings, calls };
}

function preset(id: string): CameraPreset {
	const found = CAMERA_PRESETS.find((candidate) => candidate.id === id);
	if (found === undefined) throw new Error(`プリセット ${id} がありません。`);
	return found;
}

/** パネルを作る。作るだけで、ページの要素に組み込まれる。 */
function buildPanel(host: CameraHost): CameraPanel {
	return new CameraPanel(host);
}

const panel = () => byId("camera-panel", HTMLElement);

function sliders(): HTMLInputElement[] {
	return [...panel().querySelectorAll<HTMLInputElement>("input[type=range]")];
}

function slider(index: number): HTMLInputElement {
	const found = sliders()[index];
	if (found === undefined) throw new Error(`${index} 番目のスライダーがありません。`);
	return found;
}

function drag(input: HTMLInputElement, value: number): void {
	input.value = String(value);
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

function labelled(text: string): HTMLButtonElement {
	const found = [...panel().querySelectorAll("button")].find((button) => button.textContent === text);
	if (found === undefined) throw new Error(`「${text}」のボタンがありません。`);
	return found;
}

describe("the camera panel", () => {
	usePage();

	it("starts shut and opens and closes from the camera button and its own close button", () => {
		const { host } = fakeHost();
		buildPanel(host);
		expect(panel().hidden).toBe(true);
		byId("camera-toggle", HTMLButtonElement).click();
		expect(panel().hidden).toBe(false);
		labelled("閉じる").click();
		expect(panel().hidden).toBe(true);
		byId("camera-toggle", HTMLButtonElement).click();
		byId("camera-toggle", HTMLButtonElement).click();
		expect(panel().hidden).toBe(true);
	});

	it("shows the values the game is using, on the sliders and in one line of text", () => {
		const { host } = fakeHost();
		buildPanel(host);
		const standard = DEFAULT_CAMERA.landscape;
		expect(sliders().map((input) => input.value)).toEqual([
			String(standard.pitch),
			String(standard.distance),
			String(standard.fov),
			String(standard.blur),
			String(standard.focusRange),
		]);
		expect(panel().querySelector(".camera-summary")?.textContent).toBe(describeCamera(standard, "landscape"));
		expect([...panel().querySelectorAll("output")].map((value) => value.textContent)).toEqual(
			sliders().map((input) => input.value),
		);
	});

	it("names each slider and gives it the limits of its setting", () => {
		const { host } = fakeHost();
		buildPanel(host);
		const names = [...panel().querySelectorAll("label > span")].map((name) => name.textContent);
		expect(names).toEqual(["角度", "距離", "画角", "ぼかし", "ピント幅"]);
		expect(slider(0).min).toBe("15");
		expect(slider(0).max).toBe("75");
		expect(slider(1).step).toBe("0.5");
	});

	it("changes the camera and remembers it when a slider moves", () => {
		const { host, calls, settings } = fakeHost();
		buildPanel(host);
		drag(slider(0), 40);
		expect(settings.landscape.pitch).toBe(40);
		expect(calls).toHaveLength(1);
		expect(panel().querySelector(".camera-summary")?.textContent).toContain("角度 40°");
		expect(panel().querySelectorAll("output")[0]?.textContent).toBe("40");
		const stored: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");
		expect(stored).toEqual({ landscape: { ...DEFAULT_CAMERA.landscape, pitch: 40 } });
	});

	it("keeps a slider's value inside its limits", () => {
		const { host, settings } = fakeHost();
		buildPanel(host);
		drag(slider(0), 200);
		expect(settings.landscape.pitch).toBe(75);
		expect(slider(0).value).toBe("75");
	});

	it("applies a preset, and returns to the first look with the reset button", () => {
		const { host, settings } = fakeHost();
		buildPanel(host);
		const close = preset("close");
		labelled(close.label).click();
		expect(settings.landscape).toEqual(close.settings.landscape);
		expect(slider(0).value).toBe(String(close.settings.landscape.pitch));
		labelled("初期値に戻す").click();
		expect(settings.landscape).toEqual(DEFAULT_CAMERA.landscape);
	});

	it("uses the settings for the screen shape the game is in", () => {
		const { host, settings } = fakeHost("portrait");
		buildPanel(host);
		const overhead = preset("overhead");
		labelled(overhead.label).click();
		expect(settings.portrait).toEqual(overhead.settings.portrait);
		const stored: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");
		expect(stored).toEqual({ portrait: overhead.settings.portrait });
		expect(panel().querySelector(".camera-summary")?.textContent).toContain("縦画面");
	});

	it("shows the game's values again when the window is resized", () => {
		const { host, settings } = fakeHost();
		buildPanel(host);
		settings.landscape = { ...settings.landscape, fov: 33 };
		window.dispatchEvent(new Event("resize"));
		expect(slider(2).value).toBe("33");
	});

	it("shows the game's values again each time it opens", () => {
		const { host, settings } = fakeHost();
		buildPanel(host);
		settings.landscape = { ...settings.landscape, blur: 1.5 };
		byId("camera-toggle", HTMLButtonElement).click();
		expect(slider(3).value).toBe("1.5");
	});

	it("does not let touches on the panel reach the game", () => {
		const { host } = fakeHost();
		buildPanel(host);
		let reached = false;
		document.body.addEventListener("pointerdown", () => {
			reached = true;
		});
		panel().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
		expect(reached).toBe(false);
	});
});

describe("the saved camera settings", () => {
	usePage();

	it("are given to the game when the panel is built", () => {
		const landscape = { ...DEFAULT_CAMERA.landscape, pitch: 50 };
		const portrait = { ...DEFAULT_CAMERA.portrait, fov: 40 };
		window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ landscape, portrait }));
		const { host, calls } = fakeHost();
		buildPanel(host);
		expect(calls).toEqual([
			["landscape", landscape],
			["portrait", portrait],
		]);
		expect(slider(0).value).toBe("50");
	});

	it("are still read from the key of the project's earlier name", () => {
		const landscape = { ...DEFAULT_CAMERA.landscape, pitch: 61 };
		window.localStorage.setItem(OLD_STORAGE_KEY, JSON.stringify({ landscape }));
		const { host, calls } = fakeHost();
		buildPanel(host);
		expect(calls).toEqual([["landscape", landscape]]);
	});

	it("are brought inside the limits", () => {
		window.localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify({ landscape: { ...DEFAULT_CAMERA.landscape, pitch: 500 } }),
		);
		const { host, settings } = fakeHost();
		buildPanel(host);
		expect(settings.landscape.pitch).toBe(75);
	});

	it("are ignored when they are missing, damaged or of the wrong shape", () => {
		for (const saved of [null, "{", "42", "null", JSON.stringify({ landscape: { pitch: 1 } })]) {
			window.localStorage.clear();
			if (saved !== null) window.localStorage.setItem(STORAGE_KEY, saved);
			const { host, calls } = fakeHost();
			buildPanel(host);
			expect(calls, `${saved}`).toEqual([]);
		}
	});

	it("still work for the session when the browser will not keep them", () => {
		const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new Error("容量がありません。");
		});
		try {
			const { host, settings } = fakeHost();
			buildPanel(host);
			drag(slider(0), 30);
			expect(settings.landscape.pitch).toBe(30);
			expect(refuse).toHaveBeenCalled();
		} finally {
			refuse.mockRestore();
		}
	});

	it("are ignored when the browser will not even say what it has kept", () => {
		const refuse = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new Error("使えません。");
		});
		try {
			const { host, calls } = fakeHost();
			buildPanel(host);
			expect(calls).toEqual([]);
		} finally {
			refuse.mockRestore();
		}
	});
});

describe("copying the values", () => {
	usePage();

	it("puts the line of text on the clipboard and says so", async () => {
		const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
		try {
			const { host } = fakeHost();
			buildPanel(host);
			const copy = labelled("値をコピー");
			copy.click();
			await vi.waitFor(() => {
				expect(copy.textContent).toBe("コピーしました");
			});
			expect(write).toHaveBeenCalledWith(describeCamera(DEFAULT_CAMERA.landscape, "landscape"));
		} finally {
			write.mockRestore();
		}
	});

	it("asks the player to select the text when the clipboard refuses", async () => {
		const write = vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("拒否されました。"));
		try {
			const { host } = fakeHost();
			buildPanel(host);
			const copy = labelled("値をコピー");
			copy.click();
			await vi.waitFor(() => {
				expect(copy.textContent).toBe("上の文字を選択してください");
			});
		} finally {
			write.mockRestore();
		}
	});
});
