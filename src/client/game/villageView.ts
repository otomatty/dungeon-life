import { Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry } from "three";
import type { Art } from "./art.ts";
import { groundHeight, STORES, tileCenter, type TilePos } from "./map.ts";
import { createSpriteGeometry, createSpriteMaterials, createSpriteMesh } from "./spriteMesh.ts";
import type { Stores } from "./stores.ts";

// What the work of the village looks like: how high the goods are heaped up, and which land
// someone who is being shown a job has taken in.

/** The marks lie a little lower than the one under the hero's hands (see farmView.ts). */
const MARK_GAP = 0.03;
/** Six cards, each for a square of five tiles by five. */
const MOST_MARKS = 150;
/** A store that always has room looks full from this many pieces on. */
const HEAPED_UP = 40;

export class VillageView {
	readonly object = new Group();
	/** For every store: its pictures, from empty to full. Only one of them is shown. */
	private readonly heaps = new Map<string, readonly Mesh[]>();
	private readonly marks: InstancedMesh;
	private marked = "";

	constructor(art: Art) {
		for (const store of STORES) {
			const { x, z } = tileCenter(store.tx, store.tz);
			const pictures = art.sprites[store.kind].map((picture) => {
				const mesh = createSpriteMesh(
					createSpriteGeometry(picture.width, picture.height),
					createSpriteMaterials(picture.texture),
				);
				mesh.position.set(x, groundHeight(store.tx, store.tz), z);
				this.object.add(mesh);
				return mesh;
			});
			this.heaps.set(store.id, pictures);
		}

		const geometry = new PlaneGeometry(1, 1);
		geometry.rotateX(-Math.PI / 2);
		this.marks = new InstancedMesh(
			geometry,
			new MeshBasicMaterial({
				map: art.sprites.tileMark.texture,
				transparent: true,
				opacity: 0.4,
				depthTest: false,
				depthWrite: false,
			}),
			MOST_MARKS,
		);
		this.marks.count = 0;
		// The marks move about, and what the mesh covers is measured only once.
		this.marks.frustumCulled = false;
		this.object.add(this.marks);
	}

	/** Shows how much there is in every store. */
	showStores(stores: Stores) {
		for (const [id, pictures] of this.heaps) {
			const { total, room } = stores.fill(id);
			// Even a single piece can be seen, and the last picture is for a store that is full.
			const share = Math.min(1, total / (Number.isFinite(room) ? room : HEAPED_UP));
			const fill = total === 0 ? 0 : 1 + Math.floor(share * (pictures.length - 2));
			for (const [index, picture] of pictures.entries()) picture.visible = index === fill;
		}
	}

	/** Frames the tiles that are left to somebody. */
	markTiles(tiles: readonly TilePos[]) {
		const places = tiles.map(({ tx, tz }) => `${tx},${tz}`).join(" ");
		if (places === this.marked) return;
		this.marked = places;
		const matrix = new Matrix4();
		this.marks.count = Math.min(tiles.length, MOST_MARKS);
		for (const [index, { tx, tz }] of tiles.slice(0, MOST_MARKS).entries()) {
			const { x, z } = tileCenter(tx, tz);
			this.marks.setMatrixAt(index, matrix.makeTranslation(x, groundHeight(tx, tz) + MARK_GAP, z));
		}
		this.marks.instanceMatrix.needsUpdate = true;
	}
}
