import { Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry } from "three";
import type { Art } from "./art.ts";
import type { Farm } from "./farm.ts";
import { groundHeight, tileCenter, type Tile, type TilePos, type Valley } from "./map.ts";
import { createRandom } from "./random.ts";
import { Copy, SpriteBatch } from "./spriteBatch.ts";

// The wasteland and what the hero has made of it. Everything that can ever be seen on a tile is
// built once; clearing a tile only takes copies away, or puts them back.

/** The cleared ground lies this far above the wild ground, and the mark above both, so they do not flicker. */
const CLEARED_GAP = 0.02;
const MARK_GAP = 0.04;

/** What is drawn on one tile of the wasteland. */
interface Plot {
	/** Goes when the tile is cut. */
	weeds: Copy[];
	/** Rock, stump or dead tree: goes when it is taken away. */
	things: Copy[];
	/** The ground that shows once the tile is cut. */
	ground: Copy;
}

function flatTile(): PlaneGeometry {
	const geometry = new PlaneGeometry(1, 1);
	geometry.rotateX(-Math.PI / 2);
	return geometry;
}

export class FarmView {
	readonly object = new Group();
	private readonly plots = new Map<string, Plot>();
	private readonly frame: Mesh;

	/** `valley`: what grows where before the hero has done any work. */
	constructor(art: Art, valley: Valley) {
		const random = createRandom(2027);
		const batch = new SpriteBatch();
		valley.forEach((row, tz) => {
			row.forEach((tile, tx) => {
				if (tile.ground !== "wild" || tile.deco === null) return;
				const { x, z } = tileCenter(tx, tz);
				const ground = new Copy(new Matrix4().makeTranslation(x, tile.height + CLEARED_GAP, z));
				this.plots.set(`${tx},${tz}`, { ...plant(art, batch, random, tile, { x, z }), ground });
			});
		});

		const grounds = new InstancedMesh(
			flatTile(),
			new MeshLambertMaterial({ map: art.tiles.cleared }),
			Math.max(1, this.plots.size),
		);
		const pieces = [...this.plots.values()].map(({ ground }) => ground);
		pieces.forEach((ground, index) => {
			ground.placeIn(grounds, index);
		});
		// Measured only once, and hidden ground has no size: do it while every tile is there.
		grounds.computeBoundingSphere();
		for (const ground of pieces) ground.setVisible(false);
		grounds.receiveShadow = true;

		// The mark shines by itself, so it is just as easy to see at night, and shows through the weeds.
		this.frame = new Mesh(
			flatTile(),
			new MeshBasicMaterial({
				map: art.sprites.tileMark.texture,
				transparent: true,
				opacity: 0.85,
				depthTest: false,
				depthWrite: false,
			}),
		);
		this.frame.visible = false;
		this.object.add(batch.build(), grounds, this.frame);
	}

	/** Shows the whole wasteland as it is now: call once a save is loaded. */
	show(farm: Farm) {
		for (const key of this.plots.keys()) {
			const [tx = 0, tz = 0] = key.split(",").map(Number);
			this.showTile(farm, { tx, tz });
		}
	}

	/** Shows one tile as it is now. */
	showTile(farm: Farm, { tx, tz }: TilePos) {
		const plot = this.plots.get(`${tx},${tz}`);
		const tile = farm.tiles[tz]?.[tx];
		if (plot === undefined || tile === undefined) return;
		plot.ground.setVisible(tile.ground === "cleared");
		for (const copy of plot.weeds) copy.setVisible(tile.ground === "wild");
		for (const copy of plot.things) copy.setVisible(tile.deco !== null);
	}

	/** Frames the tile the hero would work on, or none. */
	mark(spot: TilePos | null) {
		this.frame.visible = spot !== null;
		if (spot === null) return;
		const { x, z } = tileCenter(spot.tx, spot.tz);
		this.frame.position.set(x, groundHeight(spot.tx, spot.tz) + MARK_GAP, z);
	}
}

/** Puts what grows on a tile of the wasteland into the batch. */
function plant(
	art: Art,
	batch: SpriteBatch,
	random: () => number,
	{ deco, height: y }: Tile,
	{ x, z }: { x: number; z: number },
): { weeds: Copy[]; things: Copy[] } {
	const { sprites } = art;
	/** A small random shift, so that plants do not stand in perfectly straight rows. */
	const jitter = (amount: number) => (random() - 0.5) * amount;
	const weeds: Copy[] = [];
	const things: Copy[] = [];
	switch (deco) {
		case "weeds":
		case "bramble":
			// The wasteland is overgrown: two plants to a tile leave no gap to slip through.
			for (const [dx, dz] of [
				[-0.22, -0.2],
				[0.22, 0.2],
			] as const) {
				const size = 0.85 + random() * 0.35;
				weeds.push(batch.add(sprites[deco], x + dx + jitter(0.2), z + dz + jitter(0.2), y, size));
			}
			break;
		case "bush":
			weeds.push(batch.add(sprites.bush, x, z + 0.1, y));
			break;
		case "rock":
			things.push(batch.add(sprites.rock, x - 0.1, z, y), batch.add(sprites.rock, x + 0.3, z + 0.3, y, 0.6));
			// In front, so the rock is laid bare by cutting them.
			weeds.push(
				batch.add(sprites.weeds, x - 0.25 + jitter(0.1), z + 0.32, y, 0.75),
				batch.add(sprites.weeds, x + 0.25 + jitter(0.1), z + 0.4, y, 0.65),
			);
			break;
		case "stump":
		case "deadTree":
			things.push(batch.add(sprites[deco], x + jitter(0.3), z + jitter(0.3), y));
			// Around its foot, to be cut before anyone gets at the wood.
			weeds.push(batch.add(sprites.weeds, x + jitter(0.4), z + 0.35, y, 0.7));
			break;
		case "tree":
		case "pine":
		case "flower":
		case null:
			// None of these grow in the wasteland.
			break;
	}
	return { weeds, things };
}
