import { Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from "three";
import type { SpriteArt } from "./art.ts";
import { createSpriteGeometry, createSpriteMaterials, type SpriteMaterials } from "./spriteMesh.ts";

/** One of the many copies an InstancedMesh draws. It can be taken away and put back. */
export class Copy {
	private mesh: InstancedMesh | null = null;
	private index = 0;
	private readonly gone: Matrix4;

	constructor(private readonly matrix: Matrix4) {
		// Shrunk to nothing, but still in its place, so what the mesh covers stays the same.
		this.gone = matrix.clone().scale(new Vector3(0, 0, 0));
	}

	/** Hands the copy to the mesh that draws it, as the copy with this number. */
	placeIn(mesh: InstancedMesh, index: number) {
		this.mesh = mesh;
		this.index = index;
		mesh.setMatrixAt(index, this.matrix);
	}

	setVisible(visible: boolean) {
		if (this.mesh === null) return;
		this.mesh.setMatrixAt(this.index, visible ? this.matrix : this.gone);
		this.mesh.instanceMatrix.needsUpdate = true;
	}
}

/**
 * Collects standing sprites and draws all copies of the same picture in one go (an InstancedMesh),
 * so a whole forest costs no more than a single tree.
 */
export class SpriteBatch {
	private readonly copies = new Map<SpriteArt, Copy[]>();
	private readonly upright = new Quaternion();

	add(art: SpriteArt, x: number, z: number, y = 0, scale = 1): Copy {
		const matrix = new Matrix4().compose(new Vector3(x, y, z), this.upright, new Vector3(scale, scale, 1));
		const copy = new Copy(matrix);
		const copies = this.copies.get(art);
		if (copies === undefined) this.copies.set(art, [copy]);
		else copies.push(copy);
		return copy;
	}

	/** Builds the meshes. `materialsFor` lets a caller supply special materials for one picture. */
	build(materialsFor: (art: SpriteArt) => SpriteMaterials = (art) => createSpriteMaterials(art.texture)): Group {
		const group = new Group();
		for (const [art, copies] of this.copies) {
			const materials = materialsFor(art);
			const mesh = new InstancedMesh(createSpriteGeometry(art.width, art.height), materials.material, copies.length);
			copies.forEach((copy, index) => {
				copy.placeIn(mesh, index);
			});
			mesh.customDepthMaterial = materials.depthMaterial;
			mesh.castShadow = true;
			mesh.receiveShadow = true;
			group.add(mesh);
		}
		return group;
	}
}
