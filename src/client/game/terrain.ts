import {
	BoxGeometry,
	Group,
	InstancedMesh,
	Matrix4,
	Mesh,
	MeshLambertMaterial,
	PlaneGeometry,
	Vector3,
	type Material,
	type Texture,
} from "three";
import type { Art, Quarters } from "./art.ts";
import { MAP_DEPTH, MAP_WIDTH, TILES, tileCenter, type Ground, type Tile } from "./map.ts";
import { repeated } from "./texture.ts";

// The ground is built from unit cubes (one InstancedMesh per block type), so
// the whole terrain costs only a handful of draw calls.

// The kit's ground textures cover two tiles by two, so every kind of ground comes as four blocks,
// one for each quarter of its texture.
const SURFACES = ["grass", "path", "plaza", "cliffTop", "road"] as const;
type Surface = (typeof SURFACES)[number];
const CORNERS = ["NW", "NE", "SW", "SE"] as const;
type Corner = (typeof CORNERS)[number];
// Under the surface: "wall" is the masonry that holds up a terrace, "rock" the face of a cliff.
type BlockKind = `${Surface}${Corner}` | "rock" | `wall${Corner}`;
const BLOCK_KINDS: readonly BlockKind[] = [
	...SURFACES.flatMap((surface) => CORNERS.map((corner): BlockKind => `${surface}${corner}`)),
	...CORNERS.map((corner): BlockKind => `wall${corner}`),
	"rock",
];
/** A flight of stairs is this many steps. */
const STEPS = 4;

/** BoxGeometry face order is +x, -x, +y (top), -y (bottom), +z, -z. */
function blockMaterials(top: Texture, side: Texture): Material[] {
	const sideMaterial = new MeshLambertMaterial({ map: side });
	return [sideMaterial, sideMaterial, new MeshLambertMaterial({ map: top }), sideMaterial, sideMaterial, sideMaterial];
}

/** Which quarter of a two-by-two texture a tile shows, so that the texture runs on across tiles. */
const cornerAt = (tx: number, tz: number): Corner => `${tz % 2 === 0 ? "N" : "S"}${tx % 2 === 0 ? "W" : "E"}`;

const isRoad = (tx: number, tz: number) => {
	const ground = TILES[tz]?.[tx]?.ground;
	return ground === "path" || ground === "bridge";
};

/**
 * The kit's paved road is two tiles wide and runs north to south. A path tile is part of such a
 * road when it has path on exactly one side; that side tells which half of the picture it shows.
 */
function roadKind(tx: number, tz: number): BlockKind | null {
	const west = isRoad(tx - 1, tz);
	const east = isRoad(tx + 1, tz);
	if (west === east || !(isRoad(tx, tz - 1) || isRoad(tx, tz + 1))) return null;
	return `road${tz % 2 === 0 ? "N" : "S"}${west ? "E" : "W"}`;
}

/**
 * Cubes stacked on one tile, from the level of the meadow upwards. The top of the last cube is
 * the tile's height; everything below it is the wall of the terrace (or the face of the cliff).
 */
function blocksFor(tile: Tile, tx: number, tz: number): readonly BlockKind[] {
	const corner = cornerAt(tx, tz);
	// The masonry picture covers two cubes by two. Sideways it follows the tile; downwards it starts
	// with its upper half on the top cube (see the sides of the surface blocks) and alternates below.
	const side = tx % 2 === 0 ? "W" : "E";
	const under = (count: number, rock = false) =>
		Array.from({ length: count }, (_unused, level): BlockKind => {
			if (rock) return "rock";
			return `wall${(count - level) % 2 === 0 ? "N" : "S"}${side}`;
		});
	switch (tile.ground) {
		case "grass":
			return [...under(tile.height), `grass${corner}`];
		case "path":
			return [...under(tile.height), roadKind(tx, tz) ?? `path${corner}`];
		case "stone":
			return [...under(tile.height), `plaza${corner}`];
		case "stairs":
			// The ground the flight stands on; the steps themselves are built separately.
			return [...under(tile.height), `plaza${corner}`];
		case "cliff":
			return [...under(tile.height, true), `cliffTop${corner}`];
		case "water":
		case "bridge":
			break;
	}
	return [];
}

interface TileBounds {
	minX: number;
	maxX: number;
	minZ: number;
	maxZ: number;
}

/** World-space rectangle covering every tile for which the predicate is true. */
function boundsOf(matches: (ground: Ground) => boolean): TileBounds | null {
	const bounds: TileBounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
	for (const [tz, row] of TILES.entries()) {
		for (const [tx, tile] of row.entries()) {
			if (!matches(tile.ground)) continue;
			const { x, z } = tileCenter(tx, tz);
			bounds.minX = Math.min(bounds.minX, x - 0.5);
			bounds.maxX = Math.max(bounds.maxX, x + 0.5);
			bounds.minZ = Math.min(bounds.minZ, z - 0.5);
			bounds.maxZ = Math.max(bounds.maxZ, z + 0.5);
		}
	}
	return Number.isFinite(bounds.minX) ? bounds : null;
}

export interface Terrain {
	object: Group;
	/** Scrolls the river texture; call once per frame. */
	update(deltaSec: number): void;
}

export function createTerrain(art: Art): Terrain {
	const { tiles } = art;
	const object = new Group();
	const cube = new BoxGeometry(1, 1, 1);

	const { ground } = art;
	// The sides of the ground are the walls of the terraces: masonry, except on the cliffs.
	const tops: Record<Surface, { top: Quarters; side: Texture | null }> = {
		grass: { top: ground.grass, side: null },
		path: { top: ground.dirt, side: null },
		plaza: { top: ground.cobble, side: null },
		cliffTop: { top: ground.grass, side: tiles.rockWall },
		road: { top: ground.road, side: null },
	};
	const materials = new Map<BlockKind, Material[]>([["rock", blockMaterials(tiles.rockWall, tiles.rockWall)]]);
	const masonry = ground.rock;
	materials.set("wallNW", blockMaterials(masonry[0][0], masonry[0][0]));
	materials.set("wallNE", blockMaterials(masonry[0][1], masonry[0][1]));
	materials.set("wallSW", blockMaterials(masonry[1][0], masonry[1][0]));
	materials.set("wallSE", blockMaterials(masonry[1][1], masonry[1][1]));
	for (const surface of SURFACES) {
		const { top, side } = tops[surface];
		materials.set(`${surface}NW`, blockMaterials(top[0][0], side ?? masonry[0][0]));
		materials.set(`${surface}NE`, blockMaterials(top[0][1], side ?? masonry[0][1]));
		materials.set(`${surface}SW`, blockMaterials(top[1][0], side ?? masonry[0][0]));
		materials.set(`${surface}SE`, blockMaterials(top[1][1], side ?? masonry[0][1]));
	}

	// Gather the position of every cube, grouped by block type.
	const placements = new Map<BlockKind, Matrix4[]>(BLOCK_KINDS.map((kind) => [kind, []]));
	TILES.forEach((row, tz) => {
		row.forEach((tile, tx) => {
			const { x, z } = tileCenter(tx, tz);
			blocksFor(tile, tx, tz).forEach((kind, level) => {
				placements.get(kind)?.push(new Matrix4().makeTranslation(x, level - 0.5, z));
			});
		});
	});
	// Stairs: each flight is a row of steps, every one a quarter higher than the one south of it.
	const steps: Matrix4[] = [];
	TILES.forEach((row, tz) => {
		row.forEach((tile, tx) => {
			if (tile.ground !== "stairs") return;
			const { x, z } = tileCenter(tx, tz);
			for (let step = 0; step < STEPS; step++) {
				const rise = (step + 1) / STEPS;
				steps.push(
					new Matrix4()
						.makeTranslation(x, tile.height + rise / 2, z + 0.5 - (step + 0.5) / STEPS)
						.scale(new Vector3(1, rise, 1 / STEPS)),
				);
			}
		});
	});
	if (steps.length > 0) {
		const mesh = new InstancedMesh(cube, blockMaterials(ground.cobble[0][0], masonry[1][0]), steps.length);
		steps.forEach((matrix, index) => {
			mesh.setMatrixAt(index, matrix);
		});
		mesh.castShadow = true;
		mesh.receiveShadow = true;
		object.add(mesh);
	}

	for (const [kind, matrices] of placements) {
		if (matrices.length === 0) continue;
		const mesh = new InstancedMesh(cube, materials.get(kind), matrices.length);
		matrices.forEach((matrix, index) => {
			mesh.setMatrixAt(index, matrix);
		});
		mesh.castShadow = true;
		mesh.receiveShadow = true;
		object.add(mesh);
	}

	// A slab under everything gives the diorama its thickness and forms the river bed.
	const slabSideX = new MeshLambertMaterial({ map: repeated(tiles.rockWall, MAP_DEPTH, 1) });
	const slabSideZ = new MeshLambertMaterial({ map: repeated(tiles.rockWall, MAP_WIDTH, 1) });
	const slabTop = new MeshLambertMaterial({ map: repeated(tiles.rockWall, MAP_WIDTH, MAP_DEPTH) });
	const slab = new Mesh(new BoxGeometry(MAP_WIDTH, 1, MAP_DEPTH), [
		slabSideX,
		slabSideX,
		slabTop,
		slabTop,
		slabSideZ,
		slabSideZ,
	]);
	slab.position.y = -1.5;
	slab.receiveShadow = true;
	object.add(slab);

	let waterTexture: Texture | null = null;
	const river = boundsOf((kind) => kind === "water" || kind === "bridge");
	if (river !== null) {
		const width = river.maxX - river.minX;
		const depth = river.maxZ - river.minZ;
		// The water image is 2 tiles wide and 2 deep.
		waterTexture = repeated(tiles.water, width / 2, depth / 2);
		const water = new Mesh(
			new PlaneGeometry(width, depth),
			new MeshLambertMaterial({ map: waterTexture, transparent: true, opacity: 0.9 }),
		);
		water.rotation.x = -Math.PI / 2;
		water.position.set((river.minX + river.maxX) / 2, -0.3, (river.minZ + river.maxZ) / 2);
		water.receiveShadow = true;
		object.add(water);
	}

	const bridge = boundsOf((kind) => kind === "bridge");
	if (bridge !== null) object.add(createBridge(bridge, tiles.planks));

	return {
		object,
		update(deltaSec) {
			if (waterTexture !== null) waterTexture.offset.x -= deltaSec * 0.06;
		},
	};
}

function createBridge(bounds: TileBounds, planks: Texture): Group {
	const group = new Group();
	const width = bounds.maxX - bounds.minX;
	const depth = bounds.maxZ - bounds.minZ;
	const centreX = (bounds.minX + bounds.maxX) / 2;
	const centreZ = (bounds.minZ + bounds.maxZ) / 2;

	// The plank tile runs north-south; turn it so the boards lie across the bridge.
	const deckTexture = repeated(planks, depth, width);
	deckTexture.center.set(0.5, 0.5);
	deckTexture.rotation = Math.PI / 2;
	const deck = new Mesh(new BoxGeometry(width, 0.2, depth + 0.2), new MeshLambertMaterial({ map: deckTexture }));
	deck.position.set(centreX, -0.1, centreZ);
	deck.castShadow = true;
	deck.receiveShadow = true;
	group.add(deck);

	const timber = new MeshLambertMaterial({ map: planks, color: 0xb9a08a });
	const postGeometry = new BoxGeometry(0.14, 0.7, 0.14);
	const railGeometry = new BoxGeometry(0.1, 0.1, depth + 0.2);
	for (const side of [-1, 1]) {
		const x = centreX + side * (width / 2 - 0.07);
		for (const offset of [-0.5, 0, 0.5]) {
			const post = new Mesh(postGeometry, timber);
			post.position.set(x, 0.35, centreZ + offset * depth);
			post.castShadow = true;
			group.add(post);
		}
		const rail = new Mesh(railGeometry, timber);
		rail.position.set(x, 0.62, centreZ);
		rail.castShadow = true;
		group.add(rail);
	}
	return group;
}
