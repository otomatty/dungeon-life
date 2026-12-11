import { PerspectiveCamera, Vector3, WebGLRenderer } from "three";
import { createPostProcessing, type PostProcessing } from "../../../src/client/game/post.ts";
import { createHud } from "./hud.ts";
import { createInput } from "./input.ts";
import { loadScene } from "./scene.ts";
import { approachYaw, facingColumn, movement } from "./shared/orbit.ts";
import { QUALITY, readQuality, type Quality } from "./shared/quality.ts";
import { groundHeight, nearestWalkable, walk } from "./shared/walk.ts";

const PLAYER_SPEED = 3.4;
const PLAYER_RADIUS = 0.22;

function readNumber(query: URLSearchParams, key: string, fallback = 0): number {
	const raw = query.get(key)?.trim();
	if (raw === undefined || raw === "") return fallback;
	const value = Number(raw);
	return Number.isFinite(value) ? value : fallback;
}

async function start(canvas: HTMLCanvasElement, hud: HTMLElement, status: HTMLElement) {
	const query = new URLSearchParams(location.search);
	let yaw = ((readNumber(query, "yaw") % 360) * Math.PI) / 180;
	const input = createInput(
		canvas,
		yaw,
		readQuality(query),
		readNumber(query, "pitch", 30),
		readNumber(query, "dist", 26),
	);
	const { state } = input;
	const { scene, hero, chestHeight, sun, walkMap, updateOcclusion } = await loadScene();
	const spawn = nearestWalkable(walkMap, { x: readNumber(query, "x"), z: readNumber(query, "z") }, PLAYER_RADIUS);
	if (!spawn) throw new Error("地図に歩ける場所がありません");
	let player = spawn;
	let heading = yaw;
	const renderer = new WebGLRenderer({ canvas, antialias: false });
	renderer.info.autoReset = false;
	const camera = new PerspectiveCamera(22, 1, 0.1, 350);
	const focus = new Vector3();
	const updateHud = createHud(hud);
	let post: PostProcessing | undefined;
	let appliedQuality: Quality | undefined;
	let width = 0;
	let height = 0;
	let previous: number | undefined;

	const frame = (now: number) => {
		const elapsed = (now - (previous ?? now)) / 1000;
		const seconds = Math.min(elapsed, 0.05);
		previous = now;
		const quality = QUALITY[state.quality];
		const nextWidth = Math.max(1, Math.round(canvas.clientWidth * quality.scale));
		const nextHeight = Math.max(1, Math.round(canvas.clientHeight * quality.scale));
		if (appliedQuality !== state.quality || width !== nextWidth || height !== nextHeight) {
			appliedQuality = state.quality;
			width = nextWidth;
			height = nextHeight;
			renderer.shadowMap.enabled = quality.shadows;
			sun.castShadow = quality.shadows;
			if (quality.effects) post ??= createPostProcessing(renderer, scene, camera);
			renderer.autoClear = !quality.effects;
			renderer.setSize(width, height, false);
			if (quality.effects) post?.composer.setSize(width, height, false);
			camera.aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
			camera.updateProjectionMatrix();
		}

		yaw = approachYaw(yaw, state.targetYaw, seconds);
		const { right, down } = input.directions();
		const direction = movement(right, down, yaw);
		if (right !== 0 || down !== 0) heading = Math.atan2(direction.x, direction.z);
		const distance = seconds * PLAYER_SPEED;
		const next = walk(walkMap, player, { x: direction.x * distance, z: direction.z * distance }, PLAYER_RADIUS);
		const moving = next.x !== player.x || next.z !== player.z;
		player = next;

		const groundY = groundHeight(walkMap, player);
		hero.setPosition(player.x, player.z, groundY);
		hero.object.rotation.y = yaw;
		hero.facing = facingColumn(heading, yaw);
		hero.update(seconds, moving);

		focus.set(player.x, groundY + chestHeight, player.z);
		const horizontal = state.distance * Math.cos(state.pitch);
		camera.position.set(
			focus.x + horizontal * Math.sin(yaw),
			focus.y + state.distance * Math.sin(state.pitch),
			focus.z + horizontal * Math.cos(yaw),
		);
		camera.lookAt(focus);
		camera.updateMatrixWorld();
		updateOcclusion(camera, focus, groundY, width, height, elapsed);
		if (quality.shadows) {
			sun.target.position.set(player.x, groundY, player.z);
			sun.position.copy(sun.target.position).add({ x: -32, y: 55, z: 24 });
		}

		renderer.info.reset();
		if (quality.effects && post !== undefined) {
			post.focus.copy(focus);
			post.composer.render(seconds);
		} else {
			renderer.render(scene, camera);
		}
		updateHud(now, renderer, quality.label, player);
		requestAnimationFrame(frame);
	};
	frame(performance.now());
	status.hidden = true;
	hud.hidden = false;
	document.body.dataset["ready"] = "1";
}

const canvas = document.querySelector("canvas");
const hud = document.querySelector<HTMLElement>("#hud");
const status = document.querySelector<HTMLElement>("#status");
if (canvas && hud && status) {
	try {
		await start(canvas, hud, status);
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		status.textContent = `渋谷を表示できませんでした。 ${reason}`;
	}
}
