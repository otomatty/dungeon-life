import {
	BoxGeometry,
	BufferGeometry,
	Float32BufferAttribute,
	Group,
	Mesh,
	MeshLambertMaterial,
	Vector3,
	type Texture,
} from "three";
import type { Art } from "./art.ts";
import {
	LEVEL_HEIGHT,
	MAP_DEPTH,
	MAP_WIDTH,
	SCENERY_MARGIN,
	TILES,
	WATER_DEPTH,
	sceneryAt,
	tileCenter,
	type Climb,
	type Tile,
	type TilePos,
} from "./map.ts";
import { repeated } from "./texture.ts";

// The land is made of flat faces: the top of every tile, and the walls between tiles of different
// height. All faces with the same picture go into one mesh, so the whole valley costs only a
// handful of draw calls.

/** The land is a slab: its outer walls reach down to this height. */
const SLAB_BOTTOM = -2;
/** The river bed lies this far below the surface of the water. */
const BED_DEPTH = 0.4;
/** A flight of stairs is this many steps. */
const STEPS = 4;
/** Falling water stands this far in front of the rock behind it, so the two do not flicker. */
const FALL_GAP = 0.03;
/** Foam spreads this far from the foot of a fall. */
const FOAM_REACH = 0.35;
/** How fast the river and its falls run, in world units per second. */
const RIVER_SPEED = 0.3;
const FALL_SPEED = 1.6;

/**
 * Collects upright and level faces that share a picture. The picture is fixed to the world, not to
 * the face: it covers `span` units and runs on from one face to the next.
 */
class Faces {
	private readonly positions: number[] = [];
	private readonly normals: number[] = [];
	private readonly uvs: number[] = [];

	constructor(private readonly span: number) {}

	/** A rectangle given by its lower left corner, seen from the front, and the way to its right and upper corners. */
	private add(corner: Vector3, right: Vector3, up: Vector3) {
		const normal = right.clone().cross(up).normalize();
		for (const [r, u] of [
			[0, 0],
			[1, 0],
			[1, 1],
			[0, 0],
			[1, 1],
			[0, 1],
		] as const) {
			const x = corner.x + right.x * r + up.x * u;
			const y = corner.y + right.y * r + up.y * u;
			const z = corner.z + right.z * r + up.z * u;
			this.positions.push(x, y, z);
			this.normals.push(normal.x, normal.y, normal.z);
			this.uvs.push((normal.x === 0 ? x : z) / this.span, (normal.y === 0 ? y : -z) / this.span);
		}
	}

	/** The rectangle from the north-west corner (x0, z0) to the south-east corner (x1, z1), seen from above. */
	top(x0: number, z0: number, x1: number, z1: number, y: number) {
		this.add(new Vector3(x0, y, z1), new Vector3(x1 - x0, 0, 0), new Vector3(0, 0, z0 - z1));
	}

	/** One side of that rectangle as a wall that looks outwards. (dx, dz) tells which side. */
	side(x0: number, z0: number, x1: number, z1: number, dx: number, dz: number, bottom: number, top: number) {
		const up = new Vector3(0, top - bottom, 0);
		if (dz === 1) this.add(new Vector3(x0, bottom, z1), new Vector3(x1 - x0, 0, 0), up);
		else if (dz === -1) this.add(new Vector3(x1, bottom, z0), new Vector3(x0 - x1, 0, 0), up);
		else if (dx === 1) this.add(new Vector3(x1, bottom, z1), new Vector3(0, 0, z0 - z1), up);
		else this.add(new Vector3(x0, bottom, z0), new Vector3(0, 0, z1 - z0), up);
	}

	geometry(): BufferGeometry {
		const geometry = new BufferGeometry();
		geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
		geometry.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
		geometry.setAttribute("uv", new Float32BufferAttribute(this.uvs, 2));
		return geometry;
	}
}

const SIDES = [
	[1, 0],
	[-1, 0],
	[0, 1],
	[0, -1],
] as const;

const isWet = (tile: Tile) => tile.ground === "water" || tile.ground === "planks";
const surfaceOf = (tile: Tile) => tile.height - WATER_DEPTH;
/** Height of the solid ground of a tile: under water it is the bed, under stairs their foot. */
const groundOf = (tile: Tile) => (isWet(tile) ? surfaceOf(tile) - BED_DEPTH : tile.height);

/** The part of a tile one step of a flight takes up: `step` counts from the foot. */
function stepBounds(climbs: Climb, x: number, z: number, step: number): [number, number, number, number] {
	const near = step / STEPS;
	const far = (step + 1) / STEPS;
	if (climbs === "north") return [x - 0.5, z + 0.5 - far, x + 0.5, z + 0.5 - near];
	if (climbs === "east") return [x - 0.5 + near, z - 0.5, x - 0.5 + far, z + 0.5];
	return [x + 0.5 - far, z - 0.5, x + 0.5 - near, z + 0.5];
}

/** The map and the scenery around it. */
const isDrawn = (tx: number, tz: number) =>
	Math.max(-tx, tx - MAP_WIDTH + 1, -tz, tz - MAP_DEPTH + 1) <= SCENERY_MARGIN;

export interface Terrain {
	object: Group;
	/** Lets the river run; call once per frame. */
	update(deltaSec: number): void;
}

export function createTerrain(art: Art): Terrain {
	const { ground, tiles } = art;
	const object = new Group();
	// The kit's pictures of the ground cover two tiles by two, the stand-ins one by one.
	const surfaces = {
		grass: { faces: new Faces(2), map: ground.grass },
		path: { faces: new Faces(2), map: ground.dirt },
		stone: { faces: new Faces(2), map: ground.cobble },
		wild: { faces: new Faces(1), map: tiles.wild },
		// Every wall, from the terraces of the village to the cliffs and the river bed.
		rock: { faces: new Faces(2), map: ground.rock },
	};
	const river = new Faces(2);
	const falls = new Faces(1);

	const rock = surfaces.rock.faces;
	for (let tz = -SCENERY_MARGIN; isDrawn(0, tz); tz++) {
		for (let tx = -SCENERY_MARGIN; isDrawn(tx, 0); tx++) {
			const tile = sceneryAt(tx, tz);
			if (tile === undefined) continue;
			const { x, z } = tileCenter(tx, tz);
			const box = [x - 0.5, z - 0.5, x + 0.5, z + 0.5] as const;
			const height = groundOf(tile);

			if (tile.climbs !== null) {
				for (let step = 0; step < STEPS; step++) {
					const bounds = stepBounds(tile.climbs, x, z, step);
					const top = height + ((step + 1) / STEPS) * LEVEL_HEIGHT;
					surfaces.stone.faces.top(...bounds, top);
					for (const [dx, dz] of SIDES) rock.side(...bounds, dx, dz, height, top);
				}
			} else if (isWet(tile)) {
				rock.top(...box, height);
				river.top(...box, surfaceOf(tile));
			} else if (tile.ground === "cliff" || tile.ground === "grass") surfaces.grass.faces.top(...box, height);
			else if (tile.ground === "wild") surfaces.wild.faces.top(...box, height);
			else if (tile.ground === "stone") surfaces.stone.faces.top(...box, height);
			else surfaces.path.faces.top(...box, height);

			for (const [dx, dz] of SIDES) {
				const next = isDrawn(tx + dx, tz + dz) ? sceneryAt(tx + dx, tz + dz) : undefined;
				const foot = next === undefined ? SLAB_BOTTOM : groundOf(next);
				if (foot < height) rock.side(...box, dx, dz, foot, height);
				if (!isWet(tile)) continue;
				if (next === undefined) river.side(...box, dx, dz, height, surfaceOf(tile));
				else if (isWet(next) && surfaceOf(next) < surfaceOf(tile)) {
					const reach = [
						box[0] - FALL_GAP * Math.abs(dx),
						box[1] - FALL_GAP * Math.abs(dz),
						box[2] + FALL_GAP * Math.abs(dx),
						box[3] + FALL_GAP * Math.abs(dz),
					] as const;
					falls.side(...reach, dx, dz, surfaceOf(next), surfaceOf(tile));
					// The river only falls southwards. Foam lies just above the water below.
					if (dz === 1) falls.top(box[0], box[3], box[2], box[3] + FOAM_REACH, surfaceOf(next) + FALL_GAP);
				}
			}
		}
	}

	for (const { faces, map } of Object.values(surfaces)) {
		const mesh = new Mesh(faces.geometry(), new MeshLambertMaterial({ map }));
		mesh.castShadow = true;
		mesh.receiveShadow = true;
		object.add(mesh);
	}

	const riverTexture = repeated(tiles.water, 1, 1);
	const riverMaterial = new MeshLambertMaterial({ map: riverTexture, transparent: true, opacity: 0.9 });
	const fallTexture = repeated(tiles.waterfall, 1, 1);
	const fallMaterial = new MeshLambertMaterial({ map: fallTexture });
	for (const [faces, material] of [
		[river, riverMaterial],
		[falls, fallMaterial],
	] as const) {
		const mesh = new Mesh(faces.geometry(), material);
		mesh.receiveShadow = true;
		object.add(mesh);
	}

	for (const deck of findDecks()) object.add(createDeck(deck, tiles.planks));

	return {
		object,
		update(deltaSec) {
			// The river runs south and the falls drop: in both, the picture moves down its own height.
			riverTexture.offset.y = (riverTexture.offset.y + (deltaSec * RIVER_SPEED) / 2) % 1;
			fallTexture.offset.y = (fallTexture.offset.y + deltaSec * FALL_SPEED) % 1;
		},
	};
}

interface Deck {
	/** World-space rectangle covered by the planks. */
	minX: number;
	maxX: number;
	minZ: number;
	maxZ: number;
	height: number;
	/** A bridge has land at both ends and runs west to east. Otherwise it is a jetty, which runs out to the south. */
	bridge: boolean;
}

const isPlanks = ({ tx, tz }: TilePos) => TILES[tz]?.[tx]?.ground === "planks";

/** Every rectangle of planks in the valley. */
function findDecks(): Deck[] {
	const decks: Deck[] = [];
	TILES.forEach((row, tz) => {
		row.forEach((tile, tx) => {
			// Each rectangle is found by its north-west corner.
			if (!isPlanks({ tx, tz }) || isPlanks({ tx: tx - 1, tz }) || isPlanks({ tx, tz: tz - 1 })) return;
			let east = tx;
			let south = tz;
			while (isPlanks({ tx: east + 1, tz })) east++;
			while (isPlanks({ tx, tz: south + 1 })) south++;
			const northWest = tileCenter(tx, tz);
			const southEast = tileCenter(east, south);
			const isLand = (column: number) => {
				const beside = TILES[tz]?.[column];
				return beside !== undefined && !isWet(beside);
			};
			decks.push({
				minX: northWest.x - 0.5,
				maxX: southEast.x + 0.5,
				minZ: northWest.z - 0.5,
				maxZ: southEast.z + 0.5,
				height: tile.height,
				bridge: isLand(tx - 1) && isLand(east + 1),
			});
		});
	});
	return decks;
}

function createDeck(deck: Deck, planks: Texture): Group {
	const group = new Group();
	const width = deck.maxX - deck.minX;
	const depth = deck.maxZ - deck.minZ;
	group.position.set((deck.minX + deck.maxX) / 2, deck.height, (deck.minZ + deck.maxZ) / 2);

	// The plank picture runs north to south, which suits a bridge to the east. On a jetty it is
	// turned, so that the boards always lie across the way.
	const deckTexture = deck.bridge ? repeated(planks, width, depth) : repeated(planks, depth, width);
	if (!deck.bridge) {
		deckTexture.center.set(0.5, 0.5);
		deckTexture.rotation = Math.PI / 2;
	}
	// The boards rest on the land: a bridge at both ends, a jetty at its northern one.
	const rest = 0.1;
	const boards = new BoxGeometry(width + (deck.bridge ? rest * 2 : 0), 0.16, depth + (deck.bridge ? 0 : rest));
	const floor = new Mesh(boards, new MeshLambertMaterial({ map: deckTexture }));
	floor.position.set(0, -0.07, deck.bridge ? 0 : -rest / 2);
	floor.castShadow = true;
	floor.receiveShadow = true;
	group.add(floor);

	const timber = new MeshLambertMaterial({ map: planks, color: 0xb9a08a });
	const beam = (sizeX: number, sizeY: number, sizeZ: number, x: number, y: number, z: number) => {
		const mesh = new Mesh(new BoxGeometry(sizeX, sizeY, sizeZ), timber);
		mesh.position.set(x, y, z);
		mesh.castShadow = true;
		mesh.receiveShadow = true;
		group.add(mesh);
	};
	if (deck.bridge) {
		// The rails are low: the one in front must not hide whoever crosses.
		for (const side of [-1, 1]) {
			const z = side * (depth / 2 - 0.07);
			for (const along of [-0.5, -0.17, 0.17, 0.5]) beam(0.14, 1.2, 0.14, along * width, -0.14, z);
			beam(width + 0.2, 0.1, 0.1, 0, 0.4, z);
		}
	} else {
		for (const side of [-1, 1]) {
			for (const along of [-0.2, 0.15, 0.5])
				beam(0.16, 1.5, 0.16, side * (width / 2 - 0.02), -0.5, along * depth - 0.08);
		}
	}
	return group;
}
