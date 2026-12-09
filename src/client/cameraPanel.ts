import {
	CAMERA_KEYS,
	CAMERA_LIMITS,
	CAMERA_PRESETS,
	clampCamera,
	DEFAULT_CAMERA,
	describeCamera,
	parseCamera,
	type CameraKey,
	type CameraSettings,
	type Orientation,
} from "./game/camera.ts";

// The version changes whenever the defaults change enough that old saved values should be dropped.
const STORAGE_KEY = "dungeon-life:camera:v2";
/** The key used under the project's earlier name; settings saved then are still read. */
const OLD_STORAGE_KEY = "pixel-diorama:camera:v2";
const LABELS: Record<CameraKey, string> = {
	pitch: "角度",
	distance: "距離",
	fov: "画角",
	blur: "ぼかし",
	focusRange: "ピント幅",
};

/** What the panel needs from the game: read and change the camera for the current screen shape. */
export interface CameraHost {
	readonly orientation: Orientation;
	getCamera(): CameraSettings;
	setCamera(orientation: Orientation, settings: CameraSettings): void;
}

function element<T extends HTMLElement>(id: string): T {
	const found = document.getElementById(id);
	if (found === null) throw new Error(`Missing element #${id}`);
	return found as T;
}

function button(label: string, onClick: () => void): HTMLButtonElement {
	const node = document.createElement("button");
	node.type = "button";
	node.textContent = label;
	node.addEventListener("click", onClick);
	return node;
}

/** Settings the player changed are kept in this browser, separately for wide and tall screens. */
function loadStored(): Partial<Record<Orientation, CameraSettings>> {
	try {
		const parsed: unknown = JSON.parse(
			window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(OLD_STORAGE_KEY) ?? "null",
		);
		if (typeof parsed !== "object" || parsed === null) return {};
		const record = parsed as Record<string, unknown>;
		const result: Partial<Record<Orientation, CameraSettings>> = {};
		for (const orientation of ["landscape", "portrait"] as const) {
			const settings = parseCamera(record[orientation]);
			if (settings !== null) result[orientation] = settings;
		}
		return result;
	} catch {
		return {};
	}
}

function store(settings: Partial<Record<Orientation, CameraSettings>>) {
	try {
		window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
	} catch {
		// Storage is unavailable; the settings last until the page is closed.
	}
}

/**
 * A panel of sliders for trying out camera angles while playing. It shows the current values
 * as one line of text, so a setting that looks good can be copied and made the new default.
 */
export class CameraPanel {
	private readonly panel = element<HTMLElement>("camera-panel");
	private readonly sliders = new Map<CameraKey, { input: HTMLInputElement; value: HTMLOutputElement }>();
	private readonly summary = document.createElement("p");
	private readonly stored = loadStored();

	constructor(private readonly host: CameraHost) {
		for (const orientation of ["landscape", "portrait"] as const) {
			const settings = this.stored[orientation];
			if (settings !== undefined) host.setCamera(orientation, settings);
		}

		const presets = document.createElement("div");
		presets.className = "camera-presets";
		for (const preset of CAMERA_PRESETS) {
			presets.append(button(preset.label, () => this.apply(preset.settings[this.host.orientation])));
		}

		const rows = document.createElement("div");
		rows.className = "camera-rows";
		for (const key of CAMERA_KEYS) rows.append(this.createRow(key));

		this.summary.className = "camera-summary";
		const actions = document.createElement("div");
		actions.className = "camera-actions";
		const copy = button("値をコピー", () => {
			// Copying can be refused (for example inside an embedded preview); the text stays on screen.
			navigator.clipboard.writeText(this.summary.textContent ?? "").then(
				() => (copy.textContent = "コピーしました"),
				() => (copy.textContent = "上の文字を選択してください"),
			);
		});
		actions.append(
			copy,
			button("初期値に戻す", () => this.apply(DEFAULT_CAMERA[this.host.orientation])),
			button("閉じる", () => this.toggle(false)),
		);

		this.panel.append(presets, rows, this.summary, actions);
		// Keep taps and drags on the panel from also steering the player.
		this.panel.addEventListener("pointerdown", (event) => event.stopPropagation());

		element<HTMLButtonElement>("camera-toggle").addEventListener("click", () =>
			this.toggle(Boolean(this.panel.hidden)),
		);
		// Turning the phone switches to the other set of values.
		window.addEventListener("resize", () => this.refresh());
		this.refresh();
	}

	private createRow(key: CameraKey): HTMLLabelElement {
		const { min, max, step } = CAMERA_LIMITS[key];
		const row = document.createElement("label");
		const name = document.createElement("span");
		name.textContent = LABELS[key];
		const input = document.createElement("input");
		input.type = "range";
		input.min = String(min);
		input.max = String(max);
		input.step = String(step);
		const value = document.createElement("output");
		input.addEventListener("input", () => {
			this.apply({ ...this.host.getCamera(), [key]: Number(input.value) });
		});
		row.append(name, input, value);
		this.sliders.set(key, { input, value });
		return row;
	}

	private toggle(open: boolean) {
		this.panel.hidden = !open;
		if (open) this.refresh();
	}

	private apply(settings: CameraSettings) {
		const orientation = this.host.orientation;
		const clamped = clampCamera(settings);
		this.host.setCamera(orientation, clamped);
		this.stored[orientation] = clamped;
		store(this.stored);
		this.refresh();
	}

	/** Shows the values the game is using right now. */
	private refresh() {
		const settings = this.host.getCamera();
		for (const [key, { input, value }] of this.sliders) {
			input.value = String(settings[key]);
			value.textContent = String(settings[key]);
		}
		this.summary.textContent = describeCamera(settings, this.host.orientation);
	}
}
