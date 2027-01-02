import { Group, MathUtils, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from "three";
import type { SaveData } from "../../shared/save.ts";
import type { SaveClient } from "../save/SaveClient.ts";
import { screenSize } from "../screen.ts";
import { PlanEditor } from "../planEditor.ts";
import type { Tag, Ui } from "../ui.ts";
import { createRandom } from "./random.ts";
import { facingTowards, Wanderer } from "./wander.ts";
import { Actor } from "./Actor.ts";
import type { Art } from "./art.ts";
import { cameraOffset, DEFAULT_CAMERA, DUNGEON_CAMERA, type CameraSettings, type Orientation } from "./camera.ts";
import { MINUTE_OF, timeOfDayAt } from "./clock.ts";
import type { Deed } from "./cards.ts";
import { CONVERSATIONS, nameOf, saidBy, TEXT } from "./content.ts";
import { AutoPlay, autoModeFor, type AutoStopReason } from "./dungeon/auto.ts";
import { BIOMES, DUNGEON, DUNGEON_TEXT, MOBS, xpToNext, type ItemKind } from "./dungeon/content.ts";
import { DungeonView } from "./dungeon/DungeonView.ts";
import { Run } from "./dungeon/run.ts";
import { DungeonStepInput } from "./dungeon/stepInput.ts";
import { Farm, type JobSpot } from "./farm.ts";
import { FarmView } from "./farmView.ts";
import type { Input } from "./input.ts";
import { DayNight } from "./lighting.ts";
import {
	bumpsIntoResident,
	CAMPFIRE,
	canStandAt,
	DUNGEON_ENTRANCE,
	MAP_DEPTH,
	MAP_WIDTH,
	moveWithCollision,
	NPCS,
	PLAYER_START,
	plantValley,
	STORES,
	SCENERY_MARGIN,
	tileCenter,
	STANDING_LOOKS,
	groundHeight,
	heightAt,
} from "./map.ts";
import { newGame } from "./newGame.ts";
import { createPostProcessing, type PostProcessing } from "./post.ts";
import { createProps, type Props } from "./props.ts";
import { landToShow, nearestTo, nextToLookAt, planToShow, REACH, signsOf } from "./signs.ts";
import { createTerrain, type Terrain } from "./terrain.ts";
import { TALLY, TEACHABLE, Village } from "./village.ts";
import { VillageView } from "./villageView.ts";
import type { Worker } from "./worker.ts";
import { talkAtStore, talkWithPeddler, talkWithWorker, type Talk } from "./workTalk.ts";

const PLAYER_SPEED = 3.4;
const PLAYER_RADIUS = 0.28;
const MAX_FRAME_SECONDS = 0.05;
const CAMERA_FOLLOW_RATE = 6;
const FOCUS_HEIGHT = 0.5;
/** How far north of the hero (away from the camera) the town is still perfectly sharp, in tiles. */
const FOCUS_LEAD = 2;
/** The view widens with distance: this much wider than at the hero, the end of the drawn land must still lie outside it. */
const VIEW_SPREAD = 1.8;
/** While a plan is put right, its worker stands in the free part of the screen: this far from the middle, from 0 to 1 at the edge. */
const ASIDE = { left: 0.5, up: 0.45 };
/** In a dungeon the hero glides from tile to tile at this speed, in tiles per second. */
const STEP_SPEED = 7.5;
/** In the village the game saves by itself this often. */
const AUTOSAVE_MS = 60_000;
/** Shortest pause between two turns, so that holding a direction walks at a steady pace. */
const TURN_SECONDS = 0.14;

/** Something the button can do in town. */
interface Action {
	label: string;
	activate(): void;
}

interface Interactable extends Action {
	x: number;
	z: number;
}

/** Someone in town: their picture, and where they are going, unless they always stand still. */
interface Townsperson {
	actor: Actor;
	walker: Wanderer | Worker | null;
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
	private readonly farm: Farm;
	private readonly farmView: FarmView;
	private readonly village: Village;
	private readonly villageView: VillageView;
	/** Whom the camera shows in place of the hero, until the player does something. */
	private lookedAt: Worker | null = null;
	/** With whom the hero talks, or last talked, if it is someone who can be taught. */
	private spokenTo: Worker | null = null;
	private readonly planEditor = new PlanEditor();
	/** Whose plan is being put right, if any. */
	private edited: Worker | null = null;
	private readonly dungeon: DungeonView;
	/** The expedition in progress, or null while in town. */
	private run: Run | null = null;
	private turnCooldown = 0;
	private readonly auto = new AutoPlay();
	private readonly stepInput = new DungeonStepInput();
	/** The monster whose name and health are shown, by id. */
	private targetId: number | null = null;
	/** Where the hero stood in town before going underground. */
	private readonly townSpot = { x: PLAYER_START.x, z: PLAYER_START.z };
	/** The save the game went on from, or the start of a new game. What the game has no use for yet stays as it is. */
	private readonly origin: SaveData;
	private readonly items: Record<string, number>;
	private readonly record: { bestFloor: number; clears: number };
	private gold: number;

	/** Used over and over to find out where something is on the screen. */
	private readonly point = new Vector3();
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
	/** How far the land reaches from the middle of the screen to its edges, to the side and towards the viewer. */
	private readonly viewReach = { x: 0, z: 0 };
	private elapsedSec = 0;
	/** What the clock of the village shows, in minutes from midnight. */
	private minute: number;
	private playTimeSec: number;
	private lastFrameMs = 0;

	constructor(
		canvas: HTMLCanvasElement,
		private readonly art: Art,
		private readonly ui: Ui,
		private readonly input: Input,
		private readonly saves: SaveClient,
		private readonly save: SaveData | null,
	) {
		this.origin = save ?? newGame(Math.floor(Math.random() * 0x7fffffff));
		this.items = { ...this.origin.items };
		this.record = { bestFloor: 0, clears: 0, ...this.origin.dungeons[DUNGEON.id] };
		this.gold = this.origin.gold;
		this.minute = this.origin.time.minute;
		this.playTimeSec = this.origin.playTimeSec;
		const valley = plantValley(this.origin.seed);
		this.farm = new Farm(valley);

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
		this.props = createProps(art, valley);
		this.dayNight = new DayNight(this.scene, touchDevice ? 2048 : 4096);
		this.farmView = new FarmView(art, valley);
		this.village = new Village(this.origin.village, this.farm, (this.items[TALLY] ?? 0) > 0);
		this.villageView = new VillageView(art);
		this.town.add(this.terrain.object, this.farmView.object, this.props.object, this.villageView.object);
		this.dungeon = new DungeonView(art);
		this.dungeon.object.visible = false;
		this.scene.add(this.town, this.dungeon.object);

		this.player = new Actor(art.hero);
		ui.setIcons(art.icons);
		this.farm.restore(this.origin.land.ground);
		this.farmView.show(this.farm);
		this.returnToSpot();
		this.scene.add(this.player.object);
		this.addNpcs();
		this.addStores();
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
		ui.setMaterials(this.items);

		this.post = createPostProcessing(this.renderer, this.scene, this.camera);
		this.resize();
		window.addEventListener("resize", () => {
			this.resize();
		});
		this.snapCamera();

		ui.timeButton.addEventListener("click", () => {
			const dawns = this.dayNight.timeOfDay === "night";
			this.minute = MINUTE_OF[dawns ? "day" : "night"];
			this.showTime();
			// Until the days go by on their own (#27), this is how a new morning comes.
			if (dawns) this.village.dawn();
		});
		ui.stoppedButton.addEventListener("click", () => {
			this.lookedAt = nextToLookAt(this.village.stopped, this.lookedAt);
		});
		this.showTime(true);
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

	/** Starts the frame loop, and saves the game from time to time. */
	start() {
		this.ui.hideLoading();
		if (this.save !== null) this.ui.toast(TEXT.loaded);
		const saveQuietly = () => void this.saves.save(this.snapshot());
		// Nothing tells the game that the page is about to be closed, on a phone least of all, so it saves whenever the page is left.
		document.addEventListener("visibilitychange", () => {
			if (document.visibilityState === "hidden") saveQuietly();
		});
		window.setInterval(() => {
			if (this.run === null && document.visibilityState === "visible") saveQuietly();
		}, AUTOSAVE_MS);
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
			const wanderer = walks ? new Wanderer(home, npc.wander, random, this.farm.blocked) : null;
			const worker = wanderer !== null && TEACHABLE.includes(npc.id) ? this.village.addWorker(npc.id, wanderer) : null;
			this.npcs.push({ actor, walker: worker ?? wanderer });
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
					this.spokenTo = worker;
					this.ui.startDialogue(this.talkWith(npc.id, worker) ?? conversation);
				},
			});
		}
	}

	/** What someone has to say that depends on how the village is getting on, or null when they always say the same. */
	private talkWith(id: string, worker: Worker | null): Talk | null {
		if (worker !== null) {
			return talkWithWorker(this.village, worker, () => {
				this.putRight(worker);
			});
		}
		return id === "peddler" ? talkWithPeddler(this.village, this.items) : null;
	}

	/** Opens someone's plan. Until the player is through with it, the hero stays where they are. */
	private putRight(worker: Worker) {
		const edit = this.village.takePlan(worker);
		this.edited = worker;
		this.planEditor.open(TEXT.plan(nameOf(worker.id)), edit, (keep) => {
			this.edited = null;
			if (this.village.returnPlan(worker, keep ? edit : null)) this.ui.toast(saidBy(worker.id, "putRight"));
		});
	}

	private addStores() {
		const { stores } = this.village;
		for (const store of STORES) {
			this.interactables.push({
				...tileCenter(store.tx, store.tz),
				label: TEXT.openStore,
				activate: () => {
					const talk = talkAtStore(store, stores, this.items, (deed) => {
						this.ui.setMaterials(this.items);
						this.show(deed);
					});
					this.spokenTo = null;
					this.ui.startDialogue(talk);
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
			...this.origin,
			time: { ...this.origin.time, minute: this.minute },
			playTimeSec: Math.round(this.playTimeSec),
			player: { x, z, facing: this.player.facing },
			gold: this.gold,
			items: { ...this.items },
			land: { ...this.origin.land, ground: this.farm.draw() },
			village: { ...this.origin.village, ...this.village.draw() },
			dungeons: { ...this.origin.dungeons, [DUNGEON.id]: { ...this.record } },
		};
	}

	/** Puts the hero where they were, or in front of their house if they could not have walked there: the map may have changed since. */
	private returnToSpot() {
		const { x, z, facing } = this.origin.player;
		const reachable = canStandAt(x, z, PLAYER_RADIUS, this.farm.blocked) && this.farm.isReachableAt(x, z);
		if (reachable) this.standInTown(x, z);
		else this.standInTown(PLAYER_START.x, PLAYER_START.z);
		if (reachable) this.player.facing = facing;
	}

	/** Lights the village as the clock says. `immediate`: at once, not little by little. */
	private showTime(immediate = false) {
		this.dayNight.setTimeOfDay(timeOfDayAt(this.minute), immediate);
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

		// Work out how far the view reaches, then stop the camera before it shows where the
		// drawn land ends, to the south or on either side.
		const halfFov = MathUtils.degToRad(this.camera.fov / 2);
		const pitch = Math.atan2(this.cameraOffset.y, this.cameraOffset.z);
		const reachToBottom = this.cameraOffset.y / Math.tan(pitch + halfFov);
		const reachSideways = this.cameraOffset.length() * Math.tan(halfFov) * aspect;
		this.cameraMaxZ = MAP_DEPTH / 2 + SCENERY_MARGIN - this.cameraOffset.z + reachToBottom;
		this.cameraMaxX = Math.max(0, MAP_WIDTH / 2 + SCENERY_MARGIN - reachSideways * VIEW_SPREAD);
		this.viewReach.x = reachSideways;
		this.viewReach.z = this.cameraOffset.z - reachToBottom;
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
		if (this.edited !== null) {
			if (pressed !== null) this.planEditor.moveFocus(pressed.x, pressed.z);
			if (action) this.planEditor.pressFocused();
			control(null);
			this.player.update(deltaSec, false);
			this.farmView.mark(null);
		} else if (this.ui.dialogueOpen) {
			if (pressed !== null) this.ui.moveChoice(Math.sign(pressed.x === 0 ? pressed.z : pressed.x));
			control(this.ui.choosing ? TEXT.choose : TEXT.next);
			if (action) this.ui.advanceDialogue();
			this.player.update(deltaSec, false);
			this.farmView.mark(null);
		} else {
			this.movePlayer(deltaSec);
			const todo = this.findAction();
			control(todo?.label ?? null);
			// While the camera is with someone else, the hero cannot be seen: the first press only brings it back.
			if (action && this.lookedAt !== null) this.lookedAt = null;
			else if (action) todo?.activate();
		}
		this.updateNpcs(deltaSec, !this.ui.dialogueOpen);
		this.showVillage();

		this.ui.setPlayerSpot(this.player.object.position.x, this.player.object.position.z);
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
		for (const { actor, walker } of this.npcs) {
			if (walker === null || !strolling) {
				actor.update(deltaSec, false);
				continue;
			}
			walker.update(deltaSec, player);
			actor.setPosition(walker.x, walker.z, heightAt(walker.x, walker.z));
			actor.facing = walker.facing;
			if (walker instanceof Wanderer || !walker.labouring) actor.update(deltaSec, walker.moving);
			else actor.labour(deltaSec);
			if (walker instanceof Wanderer) continue;
			if (walker.justCut !== null) this.farmView.showTile(this.farm, walker.justCut);
			if (walker.justTold !== null) this.ui.toast(saidBy(walker.justTold.id, "learned"));
		}
	}

	/** Shows how the work of the village is getting on: what people say and carry, and how full the stores are. */
	private showVillage() {
		// The hero may have gone down into the dungeon just now: there, nothing of this is to be seen.
		if (this.run !== null) return;
		const { village, ui } = this;
		const { stores, stopped } = village;
		this.villageView.showStores(stores);
		const tags: Tag[] = [];
		for (const { x, y, z, ...sign } of signsOf(village)) {
			const spot = this.onScreen(x, y, z);
			if (spot !== null) tags.push({ ...sign, ...spot });
		}
		ui.setTags(tags);
		ui.setStopped(stopped.length);
		ui.setPlan(planToShow(village, ui.dialogueOpen ? this.spokenTo : null));
		this.villageView.markTiles(landToShow(village, this.farm));
	}

	/** Where a point of the world is on the screen, in CSS pixels, or null when it lies outside. */
	private onScreen(x: number, y: number, z: number): { x: number; y: number } | null {
		const { point } = this;
		point.set(x, y, z).project(this.camera);
		if (Math.abs(point.x) > 1 || Math.abs(point.y) > 1) return null;
		const { width, height } = screenSize();
		return { x: ((point.x + 1) / 2) * width, y: ((1 - point.y) / 2) * height };
	}

	/** Lets whoever is watching see what the hero has just done. */
	private show(deed: Deed) {
		const { watcher } = this.village;
		if (this.village.show(deed) === "tooMuch" && watcher !== null) this.ui.toast(saidBy(watcher.id, "tooMuch"));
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
			const [dx, dz] = [move.x * distance, move.z * distance];
			const next = moveWithCollision(position.x, position.z, dx, dz, PLAYER_RADIUS, this.farm.blocked);
			const blocked = this.npcs.some(
				({ actor, walker }) => walker?.letsPass !== true && bumpsIntoResident(position, next, actor.object.position),
			);
			if (!blocked) this.standInTown(next.x, next.z);
			this.player.facing = facingTowards(move.x, move.z);
			this.lookedAt = null;
		}
		this.player.update(deltaSec, moving);
	}

	/** Goes down into the dungeon: a new expedition starts on the first floor. */
	private enterDungeon() {
		this.lookedAt = null;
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
		this.ui.log(DUNGEON_TEXT.floor(this.run.floor), this.run.turn);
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
		this.auto.enterFloor();
		this.stepInput.reset();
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
		if (run !== null) this.stepInput.pressItem(item);
	}

	/**
	 * One frame underground: glide the hero to their tile, then take the next turn if one is asked for.
	 * A press made while the hero is gliding or waiting out the last turn is remembered (the last one only)
	 * and becomes the next turn.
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
		this.auto.updateControls(mode, main, action || pressed !== null || this.input.steering);
		const active = this.auto.mode;
		this.stepInput.update(deltaSec, pressed, this.input.getMove(), action);
		this.ui.setControls({
			main: {
				label: active === null ? TEXT.auto[mode] : TEXT.autoRunning[active],
				key: "F",
				running: active !== null,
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
			const command = this.stepInput.consume();
			let acted = false;
			if (command === null) {
				const result = this.auto.takeTurn(run, mode);
				acted = result.acted;
				this.showAutoStop(result.reason, run);
			} else if (command.kind === "action") {
				acted = spot === null ? (run.wait(), true) : run.interact();
			} else if (command.kind === "step") {
				acted = run.step(command.facing);
			} else {
				const used = run.use(command.item);
				this.afterTurn(run);
				if (used) this.turnCooldown = TURN_SECONDS;
			}
			if (acted) {
				this.showAutoStop(this.auto.checkHealth(hpBefore, run.hero.hp, run.hero.maxHp), run);
				this.afterTurn(run);
				this.turnCooldown = TURN_SECONDS;
			}
		}
		this.dungeon.update(deltaSec, this.elapsedSec, run, position.x, position.z);
		this.showTarget(run);
	}

	private showAutoStop(reason: AutoStopReason | null, run: Run) {
		if (reason === "enemy") this.ui.log(TEXT.autoEnemy, run.turn);
		else if (reason === "explored") this.ui.log(TEXT.autoExplored, run.turn);
		else if (reason === "lowHp") this.ui.log(TEXT.autoLowHp, run.turn);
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
		this.record.bestFloor = Math.max(this.record.bestFloor, run.floor);
		this.dungeon.sync(run);
		this.refreshStatus(run);
		if (run.outcome !== null) this.leaveDungeon(run);
	}

	/** Back to town: gold is banked (half of it if the hero fell), and the game is saved. */
	private leaveDungeon(run: Run) {
		this.stepInput.reset();
		const { outcome } = run;
		const kept = outcome === "dead" ? Math.floor(run.hero.gold / 2) : run.hero.gold;
		this.gold += kept;
		if (outcome === "cleared") this.record.clears++;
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

	/**
	 * What the button does right now: talk to (or use) what the hero looks at, else work on the
	 * wasteland in front of them, else use whatever is near. Frames the tile to work on.
	 */
	private findAction(): Action | null {
		const { x, z } = this.player.object.position;
		const nearby = this.findInteractable();
		const looksAtIt = nearby !== null && facingTowards(nearby.x - x, nearby.z - z) === this.player.facing;
		const spot = looksAtIt ? null : this.farm.jobAhead(x, z, this.player.facing);
		this.farmView.mark(spot);
		if (spot === null) return nearby;
		return {
			label: TEXT.jobs[spot.job],
			activate: () => {
				this.workOn(spot);
			},
		};
	}

	/** Cuts the weeds on a tile, or takes away what stands there, and says what that yielded. */
	private workOn(spot: JobSpot) {
		const material = this.farm.work(spot.tx, spot.tz);
		if (material === null) return;
		this.farmView.showTile(this.farm, spot);
		this.items[material] = (this.items[material] ?? 0) + 1;
		this.ui.setMaterials(this.items);
		if (spot.job === "cut") this.show({ do: "reap", item: "grass", at: spot });
		else if (this.village.watcher !== null) this.ui.toast(saidBy(this.village.watcher.id, "tooHard"));
		const { x, z } = tileCenter(spot.tx, spot.tz);
		const point = new Vector3(x, groundHeight(spot.tx, spot.tz) + 0.8, z).project(this.camera);
		const { width, height } = screenSize();
		this.ui.float(((point.x + 1) / 2) * width, ((1 - point.y) / 2) * height, TEXT.gathered(material), "gain");
	}

	private findInteractable(): Interactable | null {
		const { facing, object } = this.player;
		const { x, z } = object.position;
		return nearestTo(this.interactables, { x, z, facing }, REACH);
	}

	/** Jumps the camera straight to the player, with no easing (used at start-up and after loading). */
	private snapCamera() {
		this.updateCamera(Number.POSITIVE_INFINITY);
	}

	private updateCamera(deltaSec: number) {
		const lookedAt = this.edited ?? this.lookedAt;
		// The camera turns to the right of whoever's plan is open, and below them: there the screen is full of cards and buttons.
		const aside =
			this.edited === null ? { x: 0, z: 0 } : { x: this.viewReach.x * ASIDE.left, z: this.viewReach.z * ASIDE.up };
		const hero = this.player.object.position;
		const player = lookedAt === null ? hero : { x: lookedAt.x, y: heightAt(lookedAt.x, lookedAt.z), z: lookedAt.z };
		// The camera rises and sinks with the hero as they climb the terraces.
		this.cameraGoal.set(
			// What lies beyond the eastern edge then is behind the cards.
			MathUtils.clamp(player.x + aside.x, -this.cameraMaxX, this.cameraMaxX + aside.x),
			player.y,
			Math.min(player.z + aside.z, this.cameraMaxZ),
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
