import {
	BufferGeometry,
	Float32BufferAttribute,
	Group,
	Material,
	Mesh,
	MeshBasicMaterial,
	MeshLambertMaterial,
	PlaneGeometry,
	PointLight,
	Vector3,
	type Texture,
} from "three";
import { KIT_TEXTURE_SPAN, type Art, type SpriteArt, type StripArt } from "../art.ts";
import { createFlatSprite, createSpriteGeometry, createSpriteMaterials } from "../spriteMesh.ts";
import { tileTexture } from "../texture.ts";
import { biomeOf, type Biome } from "./content.ts";
import { isOpen, type FloorPlan, type Pos } from "./floor.ts";
import type { Mob, Run } from "./run.ts";

// Draws a dungeon floor in the diorama: stone floor and walls, sprites for monsters and chests,
// and torches on the walls. It only shows what the rules (run.ts) decided.
//
// The camera looks north from low down, so any wall between it and the hero would cover a long
// stretch of floor. So a wall fades away while it stands in front of floor the hero sees, and
// only then: the room the hero is in is open towards the camera, like a stage set, while every
// other wall, of this room and of rooms further back, stays up.
//
// What the hero sees is decided by the rules (run.visible, run.seen). Every tile is drawn at one
// of three strengths: seen now, remembered, or not at all, and moves smoothly from one to the next.

/** One and a half repeats of the wall texture. */
const WALL_HEIGHT = KIT_TEXTURE_SPAN * 1.5;
/** How far the dark ledge under the edge of the floor goes down. */
const LEDGE_DEPTH = 1;
/** How long a tile takes to light up, to dim, or (a wall) to appear or vanish. */
const FADE_SECONDS = 0.3;
/** A wall is taken away while the hero sees floor this many tiles or fewer straight behind it. */
const COVER_ROWS = 6;
/** How strongly a tile takes the light, and how strongly it glows by itself, in each of its three states. */
const SEEN_NOW = { light: 1, glow: 1 };
const REMEMBERED = { light: 0.3, glow: 1.4 };
const UNSEEN = { light: 0, glow: 0 };
/** The lines between the tiles lie this far above the floor, so the two never flicker against each other. */
const GRID_LIFT = 0.012;
/** Only the torches nearest the hero get a real light; a floor may have many more than this. */
const TORCH_LIGHTS = 5;
const TORCH_HEIGHT = 1.25;
const GLIDE_RATE = 16;
const TORCH_COLOR = 0xffb878;
const GATE_COLOR = 0x8fd0ff;
/** The dungeons differ a lot in how dark their stone is; showing the dark ones brighter evens them out. */
const BRIGHTNESS: Record<Biome, number> = { moss: 1, crypt: 1.8, lava: 1.9, ice: 0.75, temple: 0.8 };
const POSE_SECONDS = 0.3;
const EFFECT_SECONDS: Record<EffectKind, number> = { slash: 0.22, heal: 0.5 };

/** What a tile is (see `DungeonView.kinds`). */
const FLOOR = 1;
const WALL = 2;
const FRONT_WALL = 3;

/** Frames of a monster's strip. */
const FRAME = { stand: 0, move: 1, attack: 2, hurt: 3 } as const;
export type Pose = "attack" | "hurt";
export type EffectKind = "slash" | "heal";

/** A short animation played over a tile: the frames of a strip, shown one after another. */
class Effect {
	readonly mesh: Mesh;
	private readonly texture: Texture;
	private left = 0;

	constructor(
		private readonly art: StripArt,
		private readonly seconds: number,
	) {
		this.texture = art.texture.clone();
		this.texture.repeat.set(1 / art.frames, 1);
		const geometry = new PlaneGeometry(art.width, art.height);
		geometry.translate(0, art.height / 2, 0);
		// It is light, not a thing: it is drawn over whatever stands there and ignores the scene's lights.
		const material = new MeshBasicMaterial({
			map: this.texture,
			transparent: true,
			depthTest: false,
			depthWrite: false,
			fog: false,
		});
		this.mesh = new Mesh(geometry, material);
		this.mesh.renderOrder = 10;
		this.mesh.visible = false;
	}

	play(x: number, z: number) {
		this.mesh.position.set(x, 0.1, z + 0.3);
		this.mesh.visible = true;
		this.left = this.seconds;
	}

	update(deltaSec: number) {
		if (this.left <= 0) return;
		this.left -= deltaSec;
		const { frames } = this.art;
		this.texture.offset.x = Math.min(frames - 1, Math.floor((1 - this.left / this.seconds) * frames)) / frames;
		this.mesh.visible = this.left > 0;
	}
}

type Vec = readonly [number, number, number];

/** Collects flat four-sided faces into one mesh. The texture is laid out by position in the world, so it runs on across faces. */
class Faces {
	/** `span`: how many world units one repeat of the texture covers. */
	constructor(private readonly span = KIT_TEXTURE_SPAN) {}

	private readonly positions: number[] = [];
	private readonly colors: number[] = [];
	/** Which tile every face belongs to, in the order the faces were added. */
	private readonly tiles: number[] = [];
	private geometry: BufferGeometry | null = null;
	private readonly normals: number[] = [];
	private readonly uvs: number[] = [];
	private readonly indices: number[] = [];

	/**
	 * Adds the face with corners `origin`, `origin + u`, `origin + u + v` and `origin + v`.
	 * It faces the side from which those corners run anticlockwise.
	 */
	add(origin: Vec, u: Vec, v: Vec, tile: number) {
		this.tiles.push(tile);
		const normal = new Vector3(...u).cross(new Vector3(...v)).normalize();
		const first = this.positions.length / 3;
		for (const [du, dv] of [
			[0, 0],
			[1, 0],
			[1, 1],
			[0, 1],
		] as const) {
			const x = origin[0] + u[0] * du + v[0] * dv;
			const y = origin[1] + u[1] * du + v[1] * dv;
			const z = origin[2] + u[2] * du + v[2] * dv;
			this.positions.push(x, y, z);
			this.colors.push(0, 0, 0, 1);
			this.normals.push(normal.x, normal.y, normal.z);
			// Seen from the front, the texture is upright on walls and has north at the top on floors.
			if (Math.abs(normal.y) > 0.5) this.uvs.push(x / this.span, -z / this.span);
			else if (Math.abs(normal.z) > 0.5) this.uvs.push(x / this.span, y / this.span);
			else this.uvs.push((-normal.x * z) / this.span, y / this.span);
		}
		this.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
	}

	mesh(material: Material): Mesh {
		const geometry = new BufferGeometry();
		geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
		geometry.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
		geometry.setAttribute("uv", new Float32BufferAttribute(this.uvs, 2));
		geometry.setAttribute("color", new Float32BufferAttribute(this.colors, 4));
		geometry.setIndex(this.indices);
		this.geometry = geometry;
		return new Mesh(geometry, material);
	}

	/**
	 * Gives every face the state of its tile: how strongly it takes the light, how strongly it glows,
	 * and how solid it is. The three travel to the shader as the red, green and alpha of a colour.
	 */
	paint(light: Float32Array, glow: Float32Array, solid: Float32Array) {
		const color = this.geometry?.getAttribute("color");
		if (color === undefined) return;
		this.tiles.forEach((tile, face) => {
			for (let corner = 0; corner < 4; corner++) {
				color.setXYZW(face * 4 + corner, light[tile] ?? 0, glow[tile] ?? 0, 0, solid[tile] ?? 1);
			}
		});
		color.needsUpdate = true;
	}
}

/**
 * Lets every tile of a surface be lit, glow and fade by itself (see `Faces.paint`).
 * `fades`: the surface can go away altogether. It is then thinned out in a fine dither while it
 * fades, which needs no sorting of see-through faces and suits the pixel art.
 */
function perTile(material: MeshLambertMaterial, fades = false): MeshLambertMaterial {
	material.vertexColors = true;
	material.alphaHash = fades;
	material.onBeforeCompile = (shader) => {
		shader.fragmentShader = shader.fragmentShader
			.replace("#include <color_fragment>", "diffuseColor.rgb *= vColor.r;\n\tdiffuseColor.a *= vColor.a;")
			.replace(
				"#include <emissivemap_fragment>",
				"#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor.g;",
			);
	};
	return material;
}

interface MobSprite {
	mesh: Mesh<PlaneGeometry, MeshLambertMaterial>;
	goal: { x: number; z: number };
	/** The sprite's own copy of the strip; shifting it chooses the frame. Null for single pictures. */
	texture: Texture | null;
	frames: number;
	/** What the sprite currently shows (a sleeping mimic shows a chest). */
	look: string;
	awake: boolean;
	/** Height of the picture, in world units. */
	height: number;
	/** A frame held for a moment (attacking, hurt), and for how much longer. */
	pose: number;
	poseLeft: number;
}

/** An engraved line around every tile: dark, with a faint light edge inside it. */
function createGridTexture(): Texture {
	const size = 64;
	const canvas = document.createElement("canvas");
	canvas.width = size;
	canvas.height = size;
	const context = canvas.getContext("2d");
	if (context !== null) {
		// Half of each line lies outside the picture, so a line is three pixels on each tile and six
		// where two tiles meet: wide enough to survive the low camera, which squeezes the floor.
		context.strokeStyle = "rgb(0 0 0 / 55%)";
		context.lineWidth = 6;
		context.strokeRect(0, 0, size, size);
		context.strokeStyle = "rgb(255 255 255 / 22%)";
		context.lineWidth = 2;
		context.strokeRect(4, 4, size - 8, size - 8);
	}
	const texture = tileTexture(canvas);
	// The camera looks along the floor from low down; this keeps the far lines from breaking up.
	texture.anisotropy = 8;
	return texture;
}

/** A sprite that glows: it ignores the scene's lights and is drawn a little brighter than its picture. */
function glowing(art: SpriteArt, brightness: number): Mesh {
	const material = new MeshBasicMaterial({ map: art.texture, alphaTest: 0.5 });
	material.color.setScalar(brightness);
	const geometry = new PlaneGeometry(art.width, art.height);
	geometry.translate(0, art.height / 2, 0);
	return new Mesh(geometry, material);
}

export class DungeonView {
	readonly object = new Group();
	/** The hero's own torch. */
	private readonly heroLight = new PointLight(0xffe6cc, 0, 16, 1);
	private readonly torchLights: PointLight[] = [];
	private torches: { tile: number; mesh: Mesh; light: Vector3 }[] = [];
	/** The surfaces of the floor that are painted tile by tile. */
	private surfaces: Faces[] = [];
	/** What every tile is: 0 nothing, or FLOOR, WALL, FRONT_WALL. Indexed like the states below (see `tileIndex`). */
	private kinds = new Uint8Array(0);
	/** The state every tile is drawn in now, and the state it is moving towards. */
	private now = { light: new Float32Array(0), glow: new Float32Array(0), solid: new Float32Array(0) };
	private goal = { light: new Float32Array(0), glow: new Float32Array(0), solid: new Float32Array(0) };
	private settled = true;
	private readonly gridTexture = createGridTexture();
	private level = new Group();
	private readonly mobs = new Map<number, MobSprite>();
	private readonly chests = new Map<string, { mesh: Mesh; opened: boolean }>();
	private readonly stairs: Mesh;
	private readonly gate: Group;
	private readonly gateLight = new PointLight(GATE_COLOR, 0, 7, 1);
	private readonly exit: Mesh;
	private readonly effects: Record<EffectKind, Effect>;
	private plan: FloorPlan | null = null;

	constructor(private readonly art: Art) {
		const { sprites } = art;
		for (let i = 0; i < TORCH_LIGHTS; i++) {
			const light = new PointLight(TORCH_COLOR, 0, 9, 1);
			this.torchLights.push(light);
			this.object.add(light);
		}
		this.stairs = createFlatSprite(sprites.stairs.texture, sprites.stairs.width, sprites.stairs.height);
		// The way home after a boss: a gate that shines with its own cold light.
		this.gate = new Group();
		this.gateLight.position.set(0, 1, 0.7);
		this.gate.add(glowing(sprites.gate, 1.25), this.gateLight);
		// The doorway the hero came in through, on the first floor.
		this.exit = new Mesh(
			createSpriteGeometry(sprites.entrance.width, sprites.entrance.height),
			createSpriteMaterials(sprites.entrance.texture).material,
		);

		this.effects = {
			slash: new Effect(sprites.slash, EFFECT_SECONDS.slash),
			heal: new Effect(sprites.heal, EFFECT_SECONDS.heal),
		};
		this.object.add(
			this.heroLight,
			this.stairs,
			this.gate,
			this.exit,
			this.effects.slash.mesh,
			this.effects.heal.mesh,
			this.level,
		);
	}

	/** World position of the middle of a tile. The floor is centred on the origin. */
	worldOf(pos: Pos): { x: number; z: number } {
		const width = this.plan?.width ?? 0;
		const depth = this.plan?.depth ?? 0;
		return { x: pos.tx - width / 2 + 0.5, z: pos.tz - depth / 2 + 0.5 };
	}

	/**
	 * Builds the floor, walls and torches of the floor the run is on. Call when the floor changes.
	 * `look` shows the floor in the stone of another dungeon (for trying the textures out).
	 */
	build(run: Run, look: Biome | null = null) {
		const { plan } = run;
		const { sprites } = this.art;
		const biome = look ?? biomeOf(run.floor);
		const textures = this.art.dungeon[biome];
		this.plan = plan;
		this.clearLevel();
		for (const sprite of this.mobs.values()) this.discard(sprite);
		this.mobs.clear();
		for (const { mesh } of this.chests.values()) this.discardChest(mesh);
		this.chests.clear();

		const open = (tx: number, tz: number) => isOpen(plan, tx, tz);
		/** True where a wall stands: rock that touches the floor, corners included. Walls are one tile thick. */
		const walled = (tx: number, tz: number) => {
			if (open(tx, tz)) return false;
			for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (open(tx + dx, tz + dz)) return true;
			return false;
		};

		const brightness = BRIGHTNESS[biome];
		// Stone that no torch reaches would be pitch black, and a black wall looks like a hole in the
		// picture. So every surface also glows very faintly by itself; the tops of the walls, which
		// hardly any light reaches, a little more.
		const stone = (map: Texture, glow: number, fades = false) => {
			const material = new MeshLambertMaterial({ map, emissive: 0xffffff, emissiveMap: map });
			material.color.setScalar(brightness);
			material.emissiveIntensity = glow * brightness;
			return perTile(material, fades);
		};

		const floor = new Faces();
		const grid = new Faces(1);
		const ledge = new Faces();
		const sides = new Faces();
		const tops = new Faces();
		// One tile more than the floor plan on every side, for the walls around its outermost floor.
		const size = (plan.width + 2) * (plan.depth + 2);
		this.kinds = new Uint8Array(size);
		for (let tz = -1; tz <= plan.depth; tz++) {
			for (let tx = -1; tx <= plan.width; tx++) {
				const tile = this.tileIndex(tx, tz);
				const west = tx - plan.width / 2;
				const north = tz - plan.depth / 2;
				const south = north + 1;
				if (open(tx, tz)) {
					this.kinds[tile] = FLOOR;
					floor.add([west, 0, south], [1, 0, 0], [0, 0, -1], tile);
					grid.add([west, GRID_LIFT, south], [1, 0, 0], [0, 0, -1], tile);
					// Where the floor ends, its edge shows as a dark ledge (a wall that stands there covers it).
					if (!open(tx, tz + 1)) ledge.add([west, -LEDGE_DEPTH, south], [1, 0, 0], [0, LEDGE_DEPTH, 0], tile);
					if (!open(tx + 1, tz)) ledge.add([west + 1, -LEDGE_DEPTH, south], [0, 0, -1], [0, LEDGE_DEPTH, 0], tile);
					if (!open(tx - 1, tz)) ledge.add([west, -LEDGE_DEPTH, north], [0, 0, 1], [0, LEDGE_DEPTH, 0], tile);
				} else if (walled(tx, tz)) {
					// A wall that touches the floor only from the south is a front wall (its corners included).
					const beside = open(tx - 1, tz) || open(tx + 1, tz);
					const behind = open(tx, tz + 1) || open(tx - 1, tz + 1) || open(tx + 1, tz + 1);
					this.kinds[tile] = beside || behind ? WALL : FRONT_WALL;
					// Every wall tile comes and goes by itself, so each has all the faces the camera can see.
					// Walls start as far down as the floor is thick, so wall and floor end on one line.
					const height = WALL_HEIGHT + LEDGE_DEPTH;
					tops.add([west, WALL_HEIGHT, south], [1, 0, 0], [0, 0, -1], tile);
					sides.add([west, -LEDGE_DEPTH, south], [1, 0, 0], [0, height, 0], tile);
					sides.add([west + 1, -LEDGE_DEPTH, south], [0, 0, -1], [0, height, 0], tile);
					sides.add([west, -LEDGE_DEPTH, north], [0, 0, 1], [0, height, 0], tile);
				}
			}
		}
		// Where a wall stands against the edge of the floor, wall and ledge share a plane; the ledge is
		// drawn as if a hair further away, so the wall wins and the two do not flicker.
		const ledgeMaterial = stone(textures.dark, 0.2);
		ledgeMaterial.polygonOffset = true;
		ledgeMaterial.polygonOffsetFactor = 1;
		ledgeMaterial.polygonOffsetUnits = 1;
		// The lines between the tiles are part of the floor: they are lit and shaded like it.
		const gridMaterial = new MeshLambertMaterial({ map: this.gridTexture, transparent: true, depthWrite: false });
		this.level.add(
			floor.mesh(stone(textures.floor, 0.07)),
			grid.mesh(perTile(gridMaterial)),
			ledge.mesh(ledgeMaterial),
			sides.mesh(stone(textures.wall, 0.1, true)),
			tops.mesh(stone(textures.dark, 0.2, true)),
		);
		this.surfaces = [floor, grid, ledge, sides, tops];
		const states = () => ({
			light: new Float32Array(size),
			glow: new Float32Array(size),
			solid: new Float32Array(size),
		});
		this.now = states();
		this.goal = states();

		// Torches hang on the south face of north walls. They are drawn brighter than their picture
		// and ignore the scene's lights, so they glow. A torch comes and goes with its wall.
		const torchMaterial = new MeshBasicMaterial({ map: sprites.torch.texture, alphaTest: 0.5 });
		torchMaterial.color.setScalar(1.4);
		const torchGeometry = new PlaneGeometry(sprites.torch.width, sprites.torch.height);
		this.torches = plan.torches
			.filter((torch) => walled(torch.tx, torch.tz))
			.map((torch) => {
				const { x, z } = this.worldOf(torch);
				const mesh = new Mesh(torchGeometry, torchMaterial);
				mesh.position.set(x, TORCH_HEIGHT, z + 0.52);
				this.level.add(mesh);
				return { tile: this.tileIndex(torch.tx, torch.tz), mesh, light: new Vector3(x, TORCH_HEIGHT + 0.3, z + 1.1) };
			});

		const stairs = this.worldOf(plan.stairs);
		this.stairs.position.set(stairs.x, this.stairs.position.y, stairs.z);
		// The doorway stands against the wall behind the hero's first tile.
		const start = this.worldOf(plan.start);
		this.exit.position.set(start.x, 0, start.z - 0.47);
		this.sync(run, true);
	}

	/** Brings sprites, chests and lights in line with the state of the run after a turn. */
	sync(run: Run, immediate = false) {
		const { sprites } = this.art;
		this.lookAround(run);
		if (immediate) {
			this.now.light.set(this.goal.light);
			this.now.glow.set(this.goal.glow);
			this.now.solid.set(this.goal.solid);
			for (const surface of this.surfaces) surface.paint(this.now.light, this.now.glow, this.now.solid);
			this.settled = true;
		}
		const { plan } = run;
		const known = (pos: Pos) => run.seen[pos.tz * plan.width + pos.tx] === true;
		this.stairs.visible = run.stairsOpen && known(plan.stairs);
		// The doorway is set in the wall behind the start; it goes when that wall does.
		this.exit.visible = run.floor === 1 && (this.goal.solid[this.tileIndex(plan.start.tx, plan.start.tz - 1)] ?? 0) > 0;
		this.gate.visible = run.gate !== null;
		if (run.gate !== null) {
			const { x, z } = this.worldOf(run.gate);
			this.gate.position.set(x, 0, z - 0.3);
		}

		const alive = new Set(run.mobs.map((mob) => mob.id));
		for (const [id, sprite] of this.mobs) {
			if (alive.has(id)) continue;
			this.discard(sprite);
			this.mobs.delete(id);
		}
		for (const mob of run.mobs) {
			const look = mob.kind === "mimic" && !mob.awake ? "chest" : mob.kind;
			let sprite = this.mobs.get(mob.id);
			if (sprite !== undefined && sprite.look !== look) {
				this.discard(sprite);
				sprite = undefined;
			}
			const goal = this.worldOf(mob);
			const { x, z } = goal;
			if (sprite === undefined) {
				sprite = this.createMob(mob, look, goal);
				sprite.mesh.position.set(x, 0, z);
				this.mobs.set(mob.id, sprite);
				this.object.add(sprite.mesh);
			}
			sprite.awake = mob.awake;
			sprite.goal = goal;
			if (immediate) sprite.mesh.position.set(x, 0, z);
			// A monster shows only while the hero sees the tile it stands on. A mimic that has not
			// stirred is furniture, like any chest: once seen, it stays in the picture.
			sprite.mesh.visible = look === "chest" ? known(mob) : run.sees(mob.tx, mob.tz);
		}

		for (const chest of run.chests) {
			const key = `${chest.tx},${chest.tz}`;
			const art = chest.opened ? sprites.chestOpen : sprites.chest;
			let sprite = this.chests.get(key);
			if (sprite !== undefined && sprite.opened !== chest.opened) {
				this.discardChest(sprite.mesh);
				sprite = undefined;
			}
			if (sprite === undefined) {
				const mesh = new Mesh(createSpriteGeometry(art.width, art.height), createSpriteMaterials(art.texture).material);
				const { x, z } = this.worldOf(chest);
				mesh.position.set(x, 0, z + 0.2);
				sprite = { mesh, opened: chest.opened };
				this.chests.set(key, sprite);
				this.object.add(mesh);
			}
			sprite.mesh.visible = known(chest);
		}

		// Hand the few real lights to the torches closest to the hero.
		const hero = this.worldOf(run.hero);
		// A torch burns in the picture while its wall is up; it gives light only where the hero is looking.
		for (const torch of this.torches) torch.mesh.visible = (this.goal.solid[torch.tile] ?? 0) > 0;
		const nearest = this.torches
			.filter((torch) => torch.mesh.visible && (this.goal.light[torch.tile] ?? 0) >= SEEN_NOW.light)
			.map((torch) => torch.light)
			.toSorted((a, b) => Math.hypot(a.x - hero.x, a.z - hero.z) - Math.hypot(b.x - hero.x, b.z - hero.z));
		this.torchLights.forEach((light, index) => {
			const spot = nearest[index];
			light.visible = spot !== undefined;
			if (spot !== undefined) light.position.copy(spot);
		});
	}

	/** Makes a monster show its attacking or hurt picture for a moment. */
	pose(mobId: number, pose: Pose) {
		const sprite = this.mobs.get(mobId);
		if (sprite === undefined) return;
		sprite.pose = FRAME[pose];
		sprite.poseLeft = POSE_SECONDS;
	}

	/** Plays a short animation over a tile: the flash of the hero's blade, or the light of healing. */
	play(effect: EffectKind, at: Pos) {
		const { x, z } = this.worldOf(at);
		this.effects[effect].play(x, z);
	}

	/** Where the top of a monster's picture is right now, or null if it is not shown. */
	headOf(mobId: number): Vector3 | null {
		const sprite = this.mobs.get(mobId);
		if (sprite === undefined || !sprite.mesh.visible) return null;
		const { position } = sprite.mesh;
		return new Vector3(position.x, sprite.height, position.z);
	}

	/** Call once per frame: moves and animates the monsters and makes the lights flicker. */
	update(deltaSec: number, elapsedSec: number, run: Run, heroX: number, heroZ: number) {
		const ease = 1 - Math.exp(-GLIDE_RATE * deltaSec);
		for (const sprite of this.mobs.values()) {
			const { mesh, goal, texture } = sprite;
			mesh.position.x += (goal.x - mesh.position.x) * ease;
			mesh.position.z += (goal.z - mesh.position.z) * ease;
			if (texture === null) {
				// A single picture: a slow squash and stretch keeps it alive between turns.
				mesh.scale.y = mesh.scale.x * (1 + Math.sin(elapsedSec * 3 + mesh.id) * 0.04);
				continue;
			}
			sprite.poseLeft = Math.max(0, sprite.poseLeft - deltaSec);
			// Awake monsters shift between their standing and moving pictures, each at its own beat.
			const idle = sprite.awake && Math.floor(elapsedSec * 2.5 + mesh.id * 0.37) % 2 === 1 ? FRAME.move : FRAME.stand;
			const frame = sprite.poseLeft > 0 ? sprite.pose : idle;
			texture.offset.x = Math.min(frame, sprite.frames - 1) / sprite.frames;
		}

		this.fadeTiles(deltaSec);
		this.effects.slash.update(deltaSec);
		this.effects.heal.update(deltaSec);

		const lit = run.hero.light > 0;
		const flicker = 0.9 + Math.sin(elapsedSec * 12) * 0.06 + Math.sin(elapsedSec * 27.3) * 0.04;
		this.heroLight.position.set(heroX, 2.4, heroZ + 0.6);
		this.heroLight.intensity = (lit ? 8.5 : 2.5) * flicker;
		this.heroLight.distance = lit ? 16 : 4;
		this.torchLights.forEach((light, index) => {
			light.intensity = 5.5 * (0.88 + Math.sin(elapsedSec * 10 + index * 2.1) * 0.12);
		});
		this.gateLight.intensity = 6 * (0.9 + Math.sin(elapsedSec * 2.4) * 0.1);
	}

	/** Where a tile's state is kept. The floor plan has a border of one tile on every side for its outer walls. */
	private tileIndex(tx: number, tz: number): number {
		return (tz + 1) * ((this.plan?.width ?? 0) + 2) + tx + 1;
	}

	/**
	 * Decides how every tile should be drawn after a turn: floor as the hero sees or remembers it,
	 * walls like the floor they stand next to, and no wall in front of floor the hero sees.
	 */
	private lookAround(run: Run) {
		const { plan } = run;
		const { light, glow, solid } = this.goal;
		const seen = (tx: number, tz: number) => tx >= 0 && tx < plan.width && run.seen[tz * plan.width + tx] === true;
		for (let tz = -1; tz <= plan.depth; tz++) {
			for (let tx = -1; tx <= plan.width; tx++) {
				const tile = this.tileIndex(tx, tz);
				const kind = this.kinds[tile];
				if (kind === undefined || kind === 0) continue;
				let state = UNSEEN;
				let covers = false;
				if (kind === FLOOR) {
					state = run.sees(tx, tz) ? SEEN_NOW : seen(tx, tz) ? REMEMBERED : UNSEEN;
				} else {
					// A wall is as well known as the best-known floor it touches.
					for (let dz = -1; dz <= 1 && state !== SEEN_NOW; dz++) {
						for (let dx = -1; dx <= 1; dx++) {
							if (run.sees(tx + dx, tz + dz)) state = SEEN_NOW;
							else if (state === UNSEEN && seen(tx + dx, tz + dz)) state = REMEMBERED;
						}
					}
					// Seen from the low camera, a wall covers the floor straight behind it.
					for (let rows = 1; rows <= COVER_ROWS && !covers; rows++) covers = run.sees(tx, tz - rows);
					// The corners of a front wall cover nothing themselves, but go with the wall they end:
					// left standing, they would jut out towards the camera past the edge of the floor.
					if (kind === FRONT_WALL) covers ||= run.sees(tx - 1, tz - 1) || run.sees(tx + 1, tz - 1);
				}
				light[tile] = state.light;
				glow[tile] = state.glow;
				solid[tile] = kind !== FLOOR && (state === UNSEEN || covers) ? 0 : 1;
			}
		}
		this.settled = false;
	}

	/** Moves every tile a little towards the state it should be in. */
	private fadeTiles(deltaSec: number) {
		if (this.settled) return;
		// The glow of a remembered tile is above 1, so every value moves at a pace that covers its own range in the same time.
		const pace = deltaSec / FADE_SECONDS;
		let moving = false;
		for (const key of ["light", "glow", "solid"] as const) {
			const now = this.now[key];
			const goal = this.goal[key];
			const step = pace * (key === "glow" ? REMEMBERED.glow : 1);
			for (let tile = 0; tile < now.length; tile++) {
				const from = now[tile] ?? 0;
				const to = goal[tile] ?? 0;
				if (from === to) continue;
				now[tile] = to > from ? Math.min(to, from + step) : Math.max(to, from - step);
				moving = true;
			}
		}
		for (const surface of this.surfaces) surface.paint(this.now.light, this.now.glow, this.now.solid);
		this.settled = !moving;
	}

	private clearLevel() {
		this.surfaces = [];
		this.torches = [];
		this.level.traverse((child) => {
			if (!(child instanceof Mesh)) return;
			const geometry: unknown = child.geometry;
			const material: unknown = child.material;
			if (geometry instanceof BufferGeometry) geometry.dispose();
			const materials: readonly unknown[] = Array.isArray(material) ? material : [material];
			for (const entry of materials) {
				if (entry instanceof Material) entry.dispose();
			}
		});
		this.object.remove(this.level);
		this.level = new Group();
		this.object.add(this.level);
	}

	private createMob(mob: Mob, look: string, goal: MobSprite["goal"]): MobSprite {
		const { sprites, mobs } = this.art;
		const art: StripArt = look === "chest" ? { ...sprites.chest, frames: 1 } : mobs[mob.kind];
		let texture: Texture | null = null;
		if (art.frames > 1) {
			texture = art.texture.clone();
			texture.repeat.set(1 / art.frames, 1);
		}
		const mesh = new Mesh(
			createSpriteGeometry(art.width, art.height),
			createSpriteMaterials(texture ?? art.texture).material,
		);
		return {
			mesh,
			goal,
			texture,
			frames: art.frames,
			look,
			awake: mob.awake,
			height: art.height,
			pose: FRAME.stand,
			poseLeft: 0,
		};
	}

	private discardChest(mesh: Mesh) {
		this.object.remove(mesh);
		mesh.geometry.dispose();
		const { material } = mesh;
		for (const entry of Array.isArray(material) ? material : [material]) entry.dispose();
	}

	private discard(sprite: MobSprite) {
		this.object.remove(sprite.mesh);
		sprite.mesh.geometry.dispose();
		sprite.mesh.material.dispose();
		sprite.texture?.dispose();
	}
}
