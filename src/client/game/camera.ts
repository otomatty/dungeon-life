// Camera settings and presets. This module has no rendering dependencies, so it can be unit-tested.
//
// The camera always looks north and never turns: every sprite is a flat plane facing south, so
// only the tilt, the distance and the lens can change.

export interface CameraSettings {
	/** How steeply the camera looks down, in degrees from horizontal. */
	pitch: number;
	/** Distance from the camera to the point it looks at, in world units. */
	distance: number;
	/** Vertical field of view, in degrees. A small value flattens the scene like a telephoto lens. */
	fov: number;
	/** Strength of the depth-of-field blur. 0 turns it off. */
	blur: number;
	/** Depth of the band around the player that stays sharp, in world units. */
	focusRange: number;
}

export type CameraKey = keyof CameraSettings;
export type Orientation = "landscape" | "portrait";

export const CAMERA_KEYS: readonly CameraKey[] = ["pitch", "distance", "fov", "blur", "focusRange"];

export const CAMERA_LIMITS: Record<CameraKey, { min: number; max: number; step: number }> = {
	pitch: { min: 15, max: 75, step: 1 },
	distance: { min: 8, max: 48, step: 0.5 },
	fov: { min: 10, max: 50, step: 1 },
	blur: { min: 0, max: 6, step: 0.1 },
	focusRange: { min: 1, max: 14, step: 0.5 },
};

export interface CameraPreset {
	id: string;
	label: string;
	settings: Record<Orientation, CameraSettings>;
}

/**
 * A tall phone screen shows a narrower slice of the world, so the same look needs the camera
 * further back with a wider lens, and a gentler blur (blur size follows the screen height).
 */
function forPortrait(landscape: CameraSettings): CameraSettings {
	return clampCamera({
		...landscape,
		distance: landscape.distance * 1.25,
		fov: landscape.fov + 8,
		blur: landscape.blur * 0.6,
	});
}

function preset(id: string, label: string, landscape: CameraSettings): CameraPreset {
	return { id, label, settings: { landscape, portrait: forPortrait(landscape) } };
}

export const CAMERA_PRESETS: readonly [CameraPreset, ...CameraPreset[]] = [
	// Low and far away through a long lens: the scene flattens like a miniature, and only a
	// narrow band around the player stays sharp.
	preset("standard", "標準", { pitch: 22, distance: 24, fov: 22, blur: 4, focusRange: 9 }),
	preset("close", "近め", { pitch: 39, distance: 15, fov: 26, blur: 3, focusRange: 5.5 }),
	preset("overhead", "見下ろし", { pitch: 56, distance: 16, fov: 26, blur: 2.5, focusRange: 6 }),
	preset("low", "ローアングル", { pitch: 24, distance: 13, fov: 30, blur: 3.5, focusRange: 4.5 }),
];

export const DEFAULT_CAMERA: Record<Orientation, CameraSettings> = CAMERA_PRESETS[0].settings;

/**
 * In a dungeon the camera sits as low as in town, so both look alike. Walls in front of the hero
 * are cut down (see DungeonView), which is what makes so low a camera usable there. Less is
 * blurred than in town, because monsters further back matter in a fight.
 */
const DUNGEON_LANDSCAPE: CameraSettings = { pitch: 22, distance: 24, fov: 22, blur: 2.5, focusRange: 12 };
export const DUNGEON_CAMERA: Record<Orientation, CameraSettings> = {
	landscape: DUNGEON_LANDSCAPE,
	portrait: forPortrait(DUNGEON_LANDSCAPE),
};

function roundToStep(value: number, step: number): number {
	return Math.round(Math.round(value / step) * step * 100) / 100;
}

/** Forces every value into its allowed range and onto its slider step. */
export function clampCamera(settings: CameraSettings): CameraSettings {
	const result = { ...settings };
	for (const key of CAMERA_KEYS) {
		const { min, max, step } = CAMERA_LIMITS[key];
		result[key] = roundToStep(Math.min(max, Math.max(min, settings[key])), step);
	}
	return result;
}

/** Reads settings from untrusted data (for example browser storage). Returns null if anything is missing. */
export function parseCamera(input: unknown): CameraSettings | null {
	if (typeof input !== "object" || input === null) return null;
	if (!("pitch" in input && "distance" in input && "fov" in input && "blur" in input && "focusRange" in input)) {
		return null;
	}
	const { pitch, distance, fov, blur, focusRange } = input;
	if (
		!isFiniteNumber(pitch) ||
		!isFiniteNumber(distance) ||
		!isFiniteNumber(fov) ||
		!isFiniteNumber(blur) ||
		!isFiniteNumber(focusRange)
	)
		return null;
	return clampCamera({ pitch, distance, fov, blur, focusRange });
}

function isFiniteNumber(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value);
}

/** Where the camera sits relative to the point it looks at: up (y) and south (z). */
export function cameraOffset(settings: CameraSettings): { y: number; z: number } {
	const pitch = (settings.pitch * Math.PI) / 180;
	return { y: settings.distance * Math.sin(pitch), z: settings.distance * Math.cos(pitch) };
}

/** One line of text with every value, for sharing a setting someone likes. */
export function describeCamera(settings: CameraSettings, orientation: Orientation): string {
	const screen = orientation === "portrait" ? "縦画面" : "横画面";
	return `${screen}: 角度 ${settings.pitch}° / 距離 ${settings.distance} / 画角 ${settings.fov}° / ぼかし ${settings.blur} / ピント幅 ${settings.focusRange}`;
}
