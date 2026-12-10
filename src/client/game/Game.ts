import { Group, MathUtils, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from "three";
import { SAVE_VERSION, type Facing, type SaveData } from "../../shared/save.ts";
import type { SaveClient } from "../save/SaveClient.ts";
import { screenSize } from "../screen.ts";
import type { Ui } from "../ui.ts";
import { createRandom } from "./random.ts";
import { facingTowards, Wanderer } from "./wander.ts";
import { Actor } from "./Actor.ts";
import type { Art } from "./art.ts";
import { cameraOffset, DEFAULT_CAMERA, DUNGEON_CAMERA, type CameraSettings, type Orientation } from "./camera.ts";
import { CONVERSATIONS, TEXT } from "./content.ts";
import { autoModeFor, nextAutoStep, type AutoMode } from "./dungeon/auto.ts";
import { BIOMES, DUNGEON, MOBS, xpToNext, type ItemKind } from "./dungeon/content.ts";
import { DungeonView } from "./dungeon/DungeonView.ts";
import { Run } from "./dungeon/run.ts";
import type { Input } from "./input.ts";
import { DayNight } from "./lighting.ts";
import {
	CAMPFIRE,
	canStandAt,
	DUNGEON_ENTRANCE,
	MAP_DEPTH,
	MAP_WIDTH,
	moveWithCollision,
	NPCS,
	PLAYER_START,
	tileCenter,
	STANDING_LOOKS,
	groundHeight,
	heightAt,
} from "./map.ts";
import { createPostProcessing, type PostProcessing } from "./post.ts";
import { createProps, type Props } from "./props.ts";
import { createTerrain, type Terrain } from "./terrain.ts";

const PLAYER_SPEED = 3.4;
const PLAYER_RADIUS = 0.28;
const INTERACT_DISTANCE = 1.5;
const MAX_FRAME_SECONDS = 0.05;
const CAMERA_FOLLOW_RATE = 6;
/** Holding a direction in a dungeon starts to repeat the step after this long, as a held key does when typing. */
const HOLD_DELAY_SECONDS = 0.35;
/** Acting by themselves, the hero stops when their health drops below this share of the full amount. */
const AUTO_STOP_HP = 0.3;
const FOCUS_HEIGHT = 0.5;
/** The hero cannot come closer than this to one of the townspeople. */
const NPC_BODY_DISTANCE = 0.6;
/** How far north of the hero (away from the camera) the town is still perfectly sharp, in tiles. */
const FOCUS_LEAD = 2;
/** How much of the diorama's side wall (below the ground) and of the empty space beside it may be shown. */
const VISIBLE_WALL_DEPTH = 2;
const VISIBLE_SIDE_MARGIN = 1;
/** In a dungeon the hero glides from tile to tile at this speed, in tiles per second. */
const STEP_SPEED = 7.5;
/** Shortest pause between two turns, so that holding a direction walks at a steady pace. */
const TURN_SECONDS = 0.14;

interface Interactable {
	x: number;
	z: number;
	label: string;
	activate(): void;
}

/** Someone in town: their picture, and (for those who stroll about) where they are going. */
interface Townsperson {
	actor: Actor;
	wanderer: Wanderer | null;
}

export class Game {
	private readonly renderer: WebGLRenderer;
	private readonly scene = new Scene();
	private readonly camera = new PerspectiveCamera(20, 1, 1, 160);
	private readonly post: PostProcessing;
	private readonly dayNight: DayNight;
	private readonly terrain: Terrain;
	private readonly props: Props;
	private readonly player: Actor;
	private readonly npcs: Townsperson[] = [];
	private readonly interactables: Interactable[] = [];
	/** Everything that belongs to the town, hidden while the hero is underground. */
	private readonly town = new Group();
	private readonly dungeon: DungeonView;
	/** The expedition in progress, or null while in town. */
	private run: Run | null = null;
	private turnCooldown = 0;
	/** What the hero is doing by themselves, turn after turn, since the large button was pressed. */
	private auto: AutoMode | null = null;
	/** The step asked for by the latest press in a dungeon, waiting for the hero to be ready. */
	private pendingStep: Facing | null = null;
	/** How long a direction has been held down in a dungeon. */
	private holdSeconds = 0;
	/** The monster whose name and health are shown, by id. */
	private targetId: number | null = null;
	/** Where the hero stood in town before going underground. */
	private readonly townSpot = { x: PLAYER_START.x, z: PLAYER_START.z };
	private gold = 0;
	private bestFloor = 0;
	private clears = 0;

	private readonly cameraTarget = new Vector3();
	private readonly cameraGoal = new Vector3();
	/** Camera position relative to the point it looks at. The camera sits to the south and never turns. */
	private readonly cameraOffset = new Vector3();
	/** A wide screen and a tall phone screen each keep their own camera settings. */
	private readonly cameraSettings: Record<Orientation, CameraSettings> = {
		landscape: { ...DEFAULT_CAMERA.landscape },
		portrait: { ...DEFAULT_CAMERA.portrait },
	};
	/** Limits on the point the camera looks at, so the view never drifts far off the edge of the diorama. */
	private cameraMaxX = 0;
	private cameraMaxZ = 0;
	private elapsedSec = 0;
	private playTimeSec = 0;
	private lastFrameMs = 0;

	constructor(
		canvas: HTMLCanvasElement,
		private readonly art: Art,
		private readonly ui: Ui,
		private readonly input: Input,
		private readonly saves: SaveClient,
	) {
		// Anti-aliasing and the default depth buffer are off: the post-processing pipeline renders
		// into its own buffers, and pixel art should stay crisp.
		this.renderer = new WebGLRenderer({
			canvas,
			antialias: false,
			stencil: false,
			depth: false,
			powerPreference: "high-performance",
		});
		const touchDevice = window.matchMedia("(pointer: coarse)").matches;
		this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, touchDevice ? 1.5 : 2));
		this.renderer.shadowMap.enabled = true;
		this.renderer.shadowMap.type = PCFShadowMap;

		this.terrain = createTerrain(art);
		this.props = createProps(art);
		this.dayNight = new DayNight(this.scene, touchDevice ? 2048 : 4096);
		this.town.add(this.terrain.object, this.props.object);
		this.dungeon = new DungeonView(art);
		this.dungeon.object.visible = false;
		this.scene.add(this.town, this.dungeon.object);

		this.player = new Actor(art.hero);
		ui.setIcons(art.icons);
		this.standInTown(PLAYER_START.x, PLAYER_START.z);
		this.scene.add(this.player.object);
		this.addNpcs();
		this.addCampfire();
		const entrance = tileCenter(DUNGEON_ENTRANCE.tx, DUNGEON_ENTRANCE.tz);
		this.interactables.push({
			...entrance,
			label: TEXT.enterDungeon,
			activate: () => {
				this.enterDungeon();
			},
		});
		ui.onUseItem = (item) => {
			this.useItem(item);
		};
		ui.setPurse(this.gold);

		this.post = createPostProcessing(this.renderer, this.scene, this.camera);
		this.resize();
		window.addEventListener("resize", () => {
			this.resize();
		});
		this.snapCamera();

		ui.timeButton.addEventListener("click", () => {
			this.dayNight.setTimeOfDay(this.dayNight.timeOfDay === "day" ? "night" : "day");
			this.refreshTimeLabel();
		});
		this.refreshTimeLabel();
		ui.setControls({ main: null, second: null });
	}

	get orientation(): Orientation {
		const { width, height } = screenSize();
		return width < height ? "portrait" : "landscape";
	}

	getCamera(): CameraSettings {
		return { ...this.cameraSettings[this.orientation] };
	}

	/** The camera in use right now: the player's own settings in town, a fixed view in a dungeon. */
	private get activeCamera(): CameraSettings {
		return this.run === null ? this.cameraSettings[this.orientation] : DUNGEON_CAMERA[this.orientation];
	}

	setCamera(orientation: Orientation, settings: CameraSettings) {
		this.cameraSettings[orientation] = { ...settings };
		if (orientation === this.orientation) this.resize();
	}

	/** Restores the last save, if there is one, and starts the frame loop. */
	async start() {
		const save = await this.saves.load();
		if (save !== null) this.restore(save);
		this.ui.hideLoading();
		this.lastFrameMs = performance.now();
		requestAnimationFrame(this.frame);
	}

	private addNpcs() {
		const random = createRandom(20261209);
		for (const npc of NPCS) {
			const conversation = CONVERSATIONS[npc.id];
			if (conversation === undefined) continue;
			const walks = npc.wander > 0 && !STANDING_LOOKS.includes(npc.look);
			const actor = new Actor(this.art.characters[npc.look], !walks);
			const home = tileCenter(npc.tx, npc.tz);
			actor.setPosition(home.x, home.z, groundHeight(npc.tx, npc.tz));
			this.town.add(actor.object);
			this.npcs.push({ actor, wanderer: walks ? new Wanderer(home, npc.wander, random) : null });
			// Whoever strolls about is spoken to where they are now, not where they started.
			const position = actor.object.position;
			this.interactables.push({
				get x() {
					return position.x;
				},
				get z() {
					return position.z;
				},
				label: TEXT.talk,
				activate: () => {
					const player = this.player.object.position;
					actor.facing = facingTowards(player.x - position.x, player.z - position.z);
					this.ui.startDialogue(conversation);
				},
			});
		}
	}

	private addCampfire() {
		const { x, z } = tileCenter(CAMPFIRE.tx, CAMPFIRE.tz);
		this.interactables.push({ x, z, label: TEXT.rest, activate: () => void this.rest() });
	}

	private async rest() {
		const location = await this.saves.save(this.snapshot());
		this.ui.toast(location === "server" ? TEXT.savedToServer : TEXT.savedToDevice);
	}

	private snapshot(): SaveData {
		// Underground, the position that matters is the one the hero will return to.
		const { x, z } = this.run === null ? this.player.object.position : this.townSpot;
		return {
			version: SAVE_VERSION,
			player: { x, z, facing: this.player.facing },
			timeOfDay: this.dayNight.timeOfDay,
			playTimeSec: Math.round(this.playTimeSec),
			gold: this.gold,
			bestFloor: this.bestFloor,
			clears: this.clears,
		};
	}

	private restore(save: SaveData) {
		// Ignore a saved position that is no longer walkable (for example after the map changed).
		if (canStandAt(save.player.x, save.player.z, PLAYER_RADIUS)) {
			this.standInTown(save.player.x, save.player.z);
			this.player.facing = save.player.facing;
			this.snapCamera();
		}
		this.dayNight.setTimeOfDay(save.timeOfDay, true);
		this.playTimeSec = save.playTimeSec;
		this.gold = save.gold;
		this.bestFloor = save.bestFloor;
		this.clears = save.clears;
		this.ui.setPurse(this.gold);
		this.refreshTimeLabel();
		this.ui.toast(TEXT.loaded);
	}

	private refreshTimeLabel() {
		this.ui.setTimeLabel(this.dayNight.timeOfDay === "day" ? TEXT.toNight : TEXT.toDay);
	}

	private resize() {
		const { width, height } = screenSize();
		const aspect = width / height;
		const settings = this.activeCamera;
		const offset = cameraOffset(settings);
		this.cameraOffset.set(0, offset.y, offset.z);
		this.camera.aspect = aspect;
		this.camera.fov = settings.fov;
		this.camera.updateProjectionMatrix();
		this.post.composer.setSize(width, height);
		this.post.depthOfField.bokehScale = settings.blur;
		this.post.depthOfField.cocMaterial.focusRange = settings.focusRange;
		this.dayNight.setCameraDistance(settings.distance);

		// Work out how far the view reaches, then stop the camera before it shows empty space
		// below the southern edge or beside the map.
		const halfFov = MathUtils.degToRad(this.camera.fov / 2);
		const pitch = Math.atan2(this.cameraOffset.y, this.cameraOffset.z);
		const reachToWallBase = (this.cameraOffset.y + VISIBLE_WALL_DEPTH) / Math.tan(pitch + halfFov);
		const reachSideways = this.cameraOffset.length() * Math.tan(halfFov) * aspect;
		this.cameraMaxZ = MAP_DEPTH / 2 - this.cameraOffset.z + reachToWallBase;
		this.cameraMaxX = Math.max(0, MAP_WIDTH / 2 + VISIBLE_SIDE_MARGIN - reachSideways);
		// A dungeon is walled in on every side, so there the camera simply follows the hero.
		if (this.run !== null) this.cameraMaxZ = this.cameraMaxX = Number.POSITIVE_INFINITY;
	}

	private readonly frame = (nowMs: number) => {
		const deltaSec = Math.min((nowMs - this.lastFrameMs) / 1000, MAX_FRAME_SECONDS);
		this.lastFrameMs = nowMs;
		this.elapsedSec += deltaSec;
		this.playTimeSec += deltaSec;

		this.update(deltaSec);
		this.post.composer.render(deltaSec);
		requestAnimationFrame(this.frame);
	};

	private update(deltaSec: number) {
		// Both are read every frame, so a press never waits for a later one.
		const second = this.input.consumeAction();
		const main = this.input.consumeMain();
		const pressed = this.input.consumeStep();
		if (this.run !== null) {
			this.updateDungeon(this.run, deltaSec, second, main, pressed);
			this.ui.update(deltaSec);
			this.updateCamera(deltaSec);
			return;
		}
		// In town there is one thing to press, and both the large button and Space do it.
		const action = second || main;
		const control = (label: string | null) => {
			this.ui.setControls({ main: label === null ? null : { label, key: "Space" }, second: null });
		};
		if (this.ui.dialogueOpen) {
			control(TEXT.next);
			if (action) this.ui.advanceDialogue();
			this.player.update(deltaSec, false);
		} else {
			this.movePlayer(deltaSec);
			const nearby = this.findInteractable();
			control(nearby?.label ?? null);
			if (action) nearby?.activate();
		}
		this.updateNpcs(deltaSec, !this.ui.dialogueOpen);

		this.ui.update(deltaSec);
		this.dayNight.update(deltaSec);
		this.terrain.update(deltaSec);
		this.props.update(deltaSec, this.elapsedSec, this.dayNight.night);
		this.post.setNight(this.dayNight.night);
		this.updateCamera(deltaSec);
	}

	/** Lets the townspeople stroll (unless everyone is standing still for a talk) and animates them. */
	private updateNpcs(deltaSec: number, strolling: boolean) {
		const player = this.player.object.position;
		for (const { actor, wanderer } of this.npcs) {
			if (wanderer === null || !strolling) {
				actor.update(deltaSec, false);
				continue;
			}
			wanderer.update(deltaSec, player);
			actor.setPosition(wanderer.x, wanderer.z, heightAt(wanderer.x, wanderer.z));
			actor.facing = wanderer.facing;
			actor.update(deltaSec, wanderer.moving);
		}
	}

	/** True when a step would walk the hero into one of the townspeople. Stepping away from them is always allowed. */
	private bumpsIntoSomeone(fromX: number, fromZ: number, toX: number, toZ: number): boolean {
		return this.npcs.some(({ actor }) => {
			const { x, z } = actor.object.position;
			const after = Math.hypot(x - toX, z - toZ);
			return after < NPC_BODY_DISTANCE && after < Math.hypot(x - fromX, z - fromZ);
		});
	}

	/** Puts the hero on the ground of the town at a point: the village is built on terraces. */
	private standInTown(x: number, z: number) {
		this.player.setPosition(x, z, heightAt(x, z));
	}

	private movePlayer(deltaSec: number) {
		const move = this.input.getMove();
		const moving = Math.hypot(move.x, move.z) > 0.01;
		if (moving) {
			const position = this.player.object.position;
			const distance = PLAYER_SPEED * deltaSec;
			const next = moveWithCollision(position.x, position.z, move.x * distance, move.z * distance, PLAYER_RADIUS);
			if (!this.bumpsIntoSomeone(position.x, position.z, next.x, next.z)) this.standInTown(next.x, next.z);
			this.player.facing = facingTowards(move.x, move.z);
		}
		this.player.update(deltaSec, moving);
	}

	/** Goes down into the dungeon: a new expedition starts on the first floor. */
	private enterDungeon() {
		const { x, z } = this.player.object.position;
		this.townSpot.x = x;
		this.townSpot.z = z;
		// A dungeon is different every time. For testing, ?seed=123 in the address makes it repeatable
		// and ?floor=6 starts on a deeper floor.
		const query = new URLSearchParams(window.location.search);
		const fixedSeed = Number(query.get("seed"));
		this.run = new Run(
			Number.isInteger(fixedSeed) && fixedSeed > 0 ? fixedSeed : Math.floor(Math.random() * 0x7fffffff),
			Number(query.get("floor")) || 1,
		);
		this.town.visible = false;
		this.dungeon.object.visible = true;
		this.dayNight.setUnderground(true);
		this.post.setNight(0.5);
		this.ui.setMode("dungeon");
		this.showFloor(this.run);
		this.ui.log(`${DUNGEON.name} ${this.run.floor}階`, this.run.turn);
		this.resize();
		this.snapCamera();
	}

	/** Shows the floor the run is on and puts the hero at its start. */
	private showFloor(run: Run) {
		// For trying out the stone of the dungeons that are still to be built: ?biome=lava, ice or temple.
		const look = BIOMES.find((biome) => biome === new URLSearchParams(window.location.search).get("biome"));
		this.dungeon.build(run, look ?? null);
		this.targetId = null;
		// A new floor is a new situation: the player decides again.
		this.auto = null;
		this.pendingStep = null;
		this.holdSeconds = 0;
		const { x, z } = this.dungeon.worldOf(run.hero);
		this.player.setPosition(x, z);
		this.player.facing = run.hero.facing;
		this.refreshStatus(run);
	}

	private refreshStatus(run: Run) {
		const { hero } = run;
		this.ui.setStatus({
			place: DUNGEON.name,
			floor: run.floor,
			xp: hero.xp,
			xpNext: xpToNext(hero.level),
			turn: run.turn,
			hp: hero.hp,
			maxHp: hero.maxHp,
			food: hero.food,
			light: hero.light,
			level: hero.level,
			gold: hero.gold,
		});
		this.ui.setItems(hero.bag);
		this.ui.drawMap(run);
	}

	private useItem(item: ItemKind) {
		const run = this.run;
		if (run === null || this.turnCooldown > 0) return;
		const used = run.use(item);
		this.afterTurn(run);
		if (used) this.turnCooldown = TURN_SECONDS;
	}

	/**
	 * One frame underground: glide the hero to their tile, then take the next turn if one is asked for.
	 * `action` is the small button (use what is underfoot, or wait); `main` is the large one, which
	 * starts or stops the hero fighting or exploring by themselves; `pressed` is a direction that
	 * was pressed since the last frame.
	 */
	private updateDungeon(
		run: Run,
		deltaSec: number,
		action: boolean,
		main: boolean,
		pressed: { x: number; z: number } | null,
	) {
		const position = this.player.object.position;
		const goal = this.dungeon.worldOf(run.hero);
		const dx = goal.x - position.x;
		const dz = goal.z - position.z;
		const distance = Math.hypot(dx, dz);
		const reach = STEP_SPEED * deltaSec;
		const moving = distance > 0.001;
		if (distance <= reach) this.player.setPosition(goal.x, goal.z);
		else this.player.setPosition(position.x + (dx / distance) * reach, position.z + (dz / distance) * reach);
		this.player.facing = run.hero.facing;
		this.player.update(deltaSec, moving);

		this.turnCooldown -= deltaSec;
		const spot = run.spot;
		// The large button offers to fight while a monster is in view and to explore otherwise.
		const mode = autoModeFor(run);
		if (main) this.auto = this.auto === null ? mode : null;
		// Steering by hand, or the small button, takes over at once.
		if (action || this.input.steering) this.auto = null;

		// One press is one step. A press made while the hero is still moving is kept for the next turn.
		// Holding a direction repeats the step only after a moment, like a held key when typing.
		const held = this.input.getMove();
		const holding = Math.hypot(held.x, held.z) > 0.5;
		if (pressed !== null) {
			this.pendingStep = facingTowards(pressed.x, pressed.z);
			this.holdSeconds = 0;
		}
		this.holdSeconds = holding ? this.holdSeconds + deltaSec : 0;
		if (holding && this.holdSeconds >= HOLD_DELAY_SECONDS) this.pendingStep ??= facingTowards(held.x, held.z);
		this.ui.setControls({
			main: {
				label: this.auto === null ? TEXT.auto[mode] : TEXT.autoRunning[this.auto],
				key: "F",
				running: this.auto !== null,
				...(mode === "attack" ? { look: "attack" as const } : {}),
			},
			second: {
				label:
					spot === "stairs" ? TEXT.descend : spot === "exit" ? TEXT.leave : spot === "gate" ? TEXT.gate : TEXT.wait,
				key: "Space",
			},
		});
		if (distance <= reach && this.turnCooldown <= 0) {
			const hpBefore = run.hero.hp;
			let acted = false;
			if (action) {
				acted = spot === null ? (run.wait(), true) : run.interact();
				this.pendingStep = null;
			} else if (this.pendingStep !== null) {
				acted = run.step(this.pendingStep);
				this.pendingStep = null;
			} else if (this.auto !== null) {
				acted = this.autoTurn(run, this.auto, mode);
			}
			if (acted) {
				// By themselves the hero fights on only while it is going well.
				const low = run.hero.maxHp * AUTO_STOP_HP;
				if (this.auto !== null && hpBefore >= low && run.hero.hp < low) this.stopAuto(TEXT.autoLowHp, run);
				this.afterTurn(run);
				this.turnCooldown = TURN_SECONDS;
			}
		}
		this.dungeon.update(deltaSec, this.elapsedSec, run, position.x, position.z);
		this.showTarget(run);
	}

	/**
	 * One turn of the hero acting by themselves. They stop when the situation changes (a monster
	 * comes into view while exploring, or the last one in view falls) and when nothing is left to do.
	 * Returns whether a turn was taken.
	 */
	private autoTurn(run: Run, auto: AutoMode, mode: AutoMode): boolean {
		if (auto !== mode) {
			this.stopAuto(mode === "attack" ? TEXT.autoEnemy : null, run);
			return false;
		}
		const facing = nextAutoStep(run, auto);
		if (facing !== null && run.step(facing)) return true;
		this.stopAuto(auto === "explore" && facing === null ? TEXT.autoExplored : null, run);
		return false;
	}

	private stopAuto(note: string | null, run: Run) {
		this.auto = null;
		if (note !== null) this.ui.log(note, run.turn);
	}

	/** Keeps the target's name and health above its head, for as long as it lives and is in sight. */
	private showTarget(run: Run) {
		const mob = run.mobs.find((candidate) => candidate.id === this.targetId);
		const head = mob === undefined ? null : this.dungeon.headOf(mob.id);
		if (mob === undefined || head === null) {
			this.targetId = null;
			this.ui.setTarget(null);
			return;
		}
		head.y += 0.15;
		head.project(this.camera);
		const screen = screenSize();
		this.ui.setTarget(
			{ name: MOBS[mob.kind].name, hp: Math.max(0, mob.hp), maxHp: mob.maxHp },
			((head.x + 1) / 2) * screen.width,
			((1 - head.y) / 2) * screen.height,
		);
	}

	/** Shows what happened during the turn that was just played. */
	private afterTurn(run: Run) {
		for (const event of run.events) {
			if (event.type === "say") this.ui.log(event.text, run.turn);
			else if (event.type === "floor") {
				this.showFloor(run);
				this.snapCamera();
			} else if (event.type === "strike") {
				if (event.by === "hero") {
					this.dungeon.play("slash", event.towards);
					// Whoever the hero strikes, or is struck by, becomes the monster shown as the target.
					this.targetId = run.mobAt(event.towards.tx, event.towards.tz)?.id ?? this.targetId;
				} else {
					this.dungeon.pose(event.by, "attack");
					this.targetId ??= event.by;
				}
			} else if (event.type === "damage" || event.type === "heal") {
				const struck = event.type === "damage" && !event.onHero ? run.mobAt(event.at.tx, event.at.tz) : undefined;
				if (struck !== undefined) this.dungeon.pose(struck.id, "hurt");
				if (event.type === "heal") this.dungeon.play("heal", event.at);
				const { x, z } = this.dungeon.worldOf(event.at);
				const point = new Vector3(x, 1.3, z).project(this.camera);
				const kind = event.type === "heal" ? "heal" : event.onHero ? "hurt" : "hit";
				const sign = event.type === "heal" ? "+" : "";
				this.ui.float(
					((point.x + 1) / 2) * screenSize().width,
					((1 - point.y) / 2) * screenSize().height,
					`${sign}${event.amount}`,
					kind,
				);
			}
		}
		this.bestFloor = Math.max(this.bestFloor, run.floor);
		this.dungeon.sync(run);
		this.refreshStatus(run);
		if (run.outcome !== null) this.leaveDungeon(run);
	}

	/** Back to town: gold is banked (half of it if the hero fell), and the game is saved. */
	private leaveDungeon(run: Run) {
		const { outcome } = run;
		const kept = outcome === "dead" ? Math.floor(run.hero.gold / 2) : run.hero.gold;
		this.gold += kept;
		if (outcome === "cleared") this.clears++;
		this.run = null;
		this.town.visible = true;
		this.dungeon.object.visible = false;
		this.dayNight.setUnderground(false);
		this.ui.setMode("town");
		this.ui.setPurse(this.gold);
		this.standInTown(this.townSpot.x, this.townSpot.z);
		this.player.facing = "down";
		this.resize();
		this.snapCamera();
		this.ui.toast(
			outcome === "cleared" ? TEXT.cleared(kept) : outcome === "dead" ? TEXT.dead(kept) : TEXT.escaped(kept),
		);
		void this.saves.save(this.snapshot());
	}

	private findInteractable(): Interactable | null {
		const { x, z } = this.player.object.position;
		let nearest: Interactable | null = null;
		let nearestDistance = INTERACT_DISTANCE;
		for (const candidate of this.interactables) {
			const distance = Math.hypot(candidate.x - x, candidate.z - z);
			if (distance < nearestDistance) {
				nearest = candidate;
				nearestDistance = distance;
			}
		}
		return nearest;
	}

	/** Jumps the camera straight to the player, with no easing (used at start-up and after loading). */
	private snapCamera() {
		this.updateCamera(Number.POSITIVE_INFINITY);
	}

	private updateCamera(deltaSec: number) {
		const player = this.player.object.position;
		// The camera rises and sinks with the hero as they climb the terraces.
		this.cameraGoal.set(
			MathUtils.clamp(player.x, -this.cameraMaxX, this.cameraMaxX),
			player.y,
			Math.min(player.z, this.cameraMaxZ),
		);
		this.cameraTarget.lerp(this.cameraGoal, 1 - Math.exp(-CAMERA_FOLLOW_RATE * deltaSec));
		this.camera.position.copy(this.cameraOffset).add(this.cameraTarget);
		this.camera.lookAt(this.cameraTarget.x, this.cameraTarget.y + FOCUS_HEIGHT, this.cameraTarget.z);

		// The player stays in focus even when the camera has stopped at the edge of the map.
		// Only what lies beyond the focus is blurred (see post.ts). The focus is put a little behind the
		// hero, so the hero and what stands around them are sharp and the blur begins further back.
		this.post.focus.set(player.x, player.y + FOCUS_HEIGHT, player.z - (this.run === null ? FOCUS_LEAD : 0));
	}
}
