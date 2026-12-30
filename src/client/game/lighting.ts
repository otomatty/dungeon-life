import { Color, DirectionalLight, Fog, HemisphereLight, Object3D, Vector3, type Scene } from "three";
import type { TimeOfDay } from "../../shared/save.ts";
import { MAP_DEPTH, MAP_WIDTH } from "./map.ts";

interface Mood {
	sunColor: Color;
	sunIntensity: number;
	skyColor: Color;
	groundColor: Color;
	ambientIntensity: number;
	background: Color;
}

// "Day" is a late, golden afternoon: a strong warm sun from low on the left, little fill light
// (so shadows stay deep), and a warm haze that swallows the distance.
const DAY: Mood = {
	sunColor: new Color(0xffd9a6),
	sunIntensity: 3.4,
	skyColor: new Color(0xc9b79a),
	groundColor: new Color(0x4a3a2c),
	ambientIntensity: 0.8,
	background: new Color(0x3b332a),
};

const NIGHT: Mood = {
	sunColor: new Color(0x9db2ff),
	sunIntensity: 1.2,
	skyColor: new Color(0x6478d8),
	groundColor: new Color(0x1a2040),
	ambientIntensity: 1.05,
	background: new Color(0x0a0f24),
};

// Underground there is no sun at all: only a faint cold glow, so that torches do the lighting.
const UNDERGROUND: Mood = {
	sunColor: new Color(0x000000),
	sunIntensity: 0,
	skyColor: new Color(0x6f7ba6),
	groundColor: new Color(0x2a2630),
	ambientIntensity: 2,
	background: new Color(0x05050a),
};

const TRANSITION_SECONDS = 1.6;

/** The lowest and highest points of the valley that matter for shadows: the lake bed, and the trees on the northern cliffs. */
const LAND_BOTTOM = -1;
const LAND_TOP = 13;

function mix(a: number, b: number, t: number): number {
	return a + (b - a) * t;
}

/** Sun / moon, sky light, background and fog, blended between a day and a night mood. */
export class DayNight {
	/** 0 = full day, 1 = full night. Eases towards the selected time of day. */
	night = 0;
	timeOfDay: TimeOfDay = "day";

	private readonly sun = new DirectionalLight();
	private readonly ambient = new HemisphereLight();
	private readonly background = new Color();
	private readonly fog: Fog;
	private underground = false;
	private cameraDistance = 0;

	/** shadowMapSize: width of the square shadow texture, in pixels (larger is sharper but heavier). */
	constructor(scene: Scene, shadowMapSize: number) {
		// One fixed shadow map covers the whole diorama, so shadows never shimmer as the camera moves.
		this.sun.position.set(-46.8, 43.2, 32.4);
		this.sun.castShadow = true;
		this.sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
		this.coverValley();
		this.sun.shadow.bias = -0.0004;
		this.sun.shadow.normalBias = 0.03;
		this.sun.shadow.radius = 2.5;

		this.fog = new Fog(this.background, 24, 52);
		scene.add(this.sun, this.sun.target, this.ambient);
		scene.background = this.background;
		scene.fog = this.fog;
		this.apply();
	}

	/** Makes the shadow map just large enough for the whole valley, from the lake to the trees on the cliffs. */
	private coverValley() {
		const { camera } = this.sun.shadow;
		const eye = new Object3D();
		eye.position.copy(this.sun.position);
		// A camera looks along -z, an ordinary object along +z: turned away from the valley, both agree.
		eye.lookAt(this.sun.position.clone().multiplyScalar(2));
		eye.updateMatrixWorld();
		const min = new Vector3(Infinity, Infinity, Infinity);
		const max = new Vector3(-Infinity, -Infinity, -Infinity);
		for (const x of [-MAP_WIDTH / 2, MAP_WIDTH / 2]) {
			for (const [z, top] of [
				[-MAP_DEPTH / 2, LAND_TOP],
				[MAP_DEPTH / 2, 0],
			] as const) {
				for (const y of [LAND_BOTTOM, top]) {
					const corner = eye.worldToLocal(new Vector3(x, y, z));
					min.min(corner);
					max.max(corner);
				}
			}
		}
		camera.left = min.x;
		camera.right = max.x;
		camera.bottom = min.y;
		camera.top = max.y;
		camera.near = -max.z;
		camera.far = -min.z;
	}

	/**
	 * Haze starts a little behind the point the camera looks at and thickens with distance, so
	 * the background fades out however far away the camera is.
	 */
	setCameraDistance(distance: number) {
		this.cameraDistance = distance;
		// Underground the darkness closes in much sooner.
		this.fog.near = distance + (this.underground ? 7 : 9);
		this.fog.far = distance + (this.underground ? 30 : 75);
	}

	/** Switches between the open sky of the surface and the dark of a dungeon. */
	setUnderground(underground: boolean) {
		this.underground = underground;
		// Without a sun there are no sun shadows to work out.
		this.sun.visible = !underground;
		this.setCameraDistance(this.cameraDistance);
		this.apply();
	}

	setTimeOfDay(timeOfDay: TimeOfDay, immediate = false) {
		this.timeOfDay = timeOfDay;
		if (immediate) {
			this.night = timeOfDay === "night" ? 1 : 0;
			this.apply();
		}
	}

	update(deltaSec: number) {
		const target = this.timeOfDay === "night" ? 1 : 0;
		if (this.night === target) return;
		const step = deltaSec / TRANSITION_SECONDS;
		this.night = target > this.night ? Math.min(target, this.night + step) : Math.max(target, this.night - step);
		this.apply();
	}

	private apply() {
		if (this.underground) {
			this.ambient.color.copy(UNDERGROUND.skyColor);
			this.ambient.groundColor.copy(UNDERGROUND.groundColor);
			this.ambient.intensity = UNDERGROUND.ambientIntensity;
			this.background.copy(UNDERGROUND.background);
			this.fog.color.copy(this.background);
			return;
		}
		// Smoothstep, so the change eases in and out.
		const t = this.night * this.night * (3 - 2 * this.night);
		this.sun.color.copy(DAY.sunColor).lerp(NIGHT.sunColor, t);
		this.sun.intensity = mix(DAY.sunIntensity, NIGHT.sunIntensity, t);
		this.ambient.color.copy(DAY.skyColor).lerp(NIGHT.skyColor, t);
		this.ambient.groundColor.copy(DAY.groundColor).lerp(NIGHT.groundColor, t);
		this.ambient.intensity = mix(DAY.ambientIntensity, NIGHT.ambientIntensity, t);
		this.background.copy(DAY.background).lerp(NIGHT.background, t);
		this.fog.color.copy(this.background);
	}
}
