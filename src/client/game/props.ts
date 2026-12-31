import {
	AdditiveBlending,
	BufferAttribute,
	BufferGeometry,
	Color,
	DoubleSide,
	Group,
	InstancedMesh,
	Matrix4,
	Mesh,
	MeshBasicMaterial,
	PlaneGeometry,
	PointLight,
	Points,
	PointsMaterial,
	Quaternion,
	Vector3,
} from "three";
import type { Art, SpriteArt } from "./art.ts";
import { createHouses } from "./houses.ts";
import {
	CAMPFIRE,
	DUNGEON_ENTRANCE,
	groundHeight,
	heightAt,
	HOUSES,
	isBlockedAt,
	LAMPS,
	MAP_DEPTH,
	MAP_WIDTH,
	PROPS,
	SCENERY_MARGIN,
	sceneryAt,
	TILES,
	tileCenter,
} from "./map.ts";
import { createSpriteGeometry, createSpriteMaterials, type SpriteMaterials } from "./spriteMesh.ts";
import { createRandom } from "./random.ts";

const WARM_LIGHT = 0xffb060;

export interface Props {
	object: Group;
	/** night: 0 = full day, 1 = full night. */
	update(deltaSec: number, elapsedSec: number, night: number): void;
}

/**
 * Collects every standing sprite in the scene and draws all copies of the same picture in one
 * go (an InstancedMesh), so a whole forest costs no more than a single tree.
 */
class SpriteBatch {
	private readonly spots = new Map<SpriteArt, Matrix4[]>();
	private readonly upright = new Quaternion();

	add(art: SpriteArt, x: number, z: number, y = 0, scale = 1) {
		const matrix = new Matrix4().compose(new Vector3(x, y, z), this.upright, new Vector3(scale, scale, 1));
		const spots = this.spots.get(art);
		if (spots === undefined) this.spots.set(art, [matrix]);
		else spots.push(matrix);
	}

	/** Builds the meshes. `materialsFor` lets a caller supply special materials for one picture. */
	build(materialsFor: (art: SpriteArt) => SpriteMaterials = (art) => createSpriteMaterials(art.texture)): Group {
		const group = new Group();
		for (const [art, spots] of this.spots) {
			const materials = materialsFor(art);
			const mesh = new InstancedMesh(createSpriteGeometry(art.width, art.height), materials.material, spots.length);
			spots.forEach((matrix, index) => {
				mesh.setMatrixAt(index, matrix);
			});
			mesh.customDepthMaterial = materials.depthMaterial;
			mesh.castShadow = true;
			mesh.receiveShadow = true;
			group.add(mesh);
		}
		return group;
	}
}

export function createProps(art: Art): Props {
	const object = new Group();
	const random = createRandom(2026);
	const batch = new SpriteBatch();
	const { sprites } = art;
	/** A small random shift, so that plants do not stand in perfectly straight rows. */
	const jitter = (amount: number) => (random() - 0.5) * amount;

	const plantTree = (pine: boolean, tx: number, tz: number) => {
		const tree = pine ? sprites.pine : sprites.trees[Math.abs(tx * 7 + tz * 13) % sprites.trees.length];
		if (tree === undefined) return;
		const { x, z } = tileCenter(tx, tz);
		batch.add(tree, x + jitter(0.3), z + jitter(0.3), sceneryAt(tx, tz)?.height ?? 0, 0.9 + random() * 0.25);
	};

	TILES.forEach((row, tz) => {
		row.forEach((tile, tx) => {
			const { x, z } = tileCenter(tx, tz);
			const y = tile.height;
			switch (tile.deco) {
				case "tree":
				case "pine":
					plantTree(tile.deco === "pine", tx, tz);
					break;
				case "bush":
					batch.add(sprites.bush, x, z + 0.1, y);
					break;
				case "rock":
					batch.add(sprites.rock, x - 0.1, z, y);
					batch.add(sprites.rock, x + 0.3, z + 0.3, y, 0.6);
					break;
				case "flower":
					for (let i = 0; i < 5; i++) {
						const flower = sprites.flowers[i % sprites.flowers.length];
						if (flower !== undefined) batch.add(flower, x + jitter(0.8), z + jitter(0.8), y);
					}
					break;
				case "weeds":
				case "bramble":
					// The wasteland is overgrown: two plants to a tile leave no gap to slip through.
					for (const [dx, dz] of [
						[-0.22, -0.2],
						[0.22, 0.2],
					] as const)
						batch.add(sprites[tile.deco], x + dx + jitter(0.2), z + dz + jitter(0.2), y, 0.85 + random() * 0.35);
					break;
				case "stump":
				case "deadTree":
					batch.add(sprites[tile.deco], x + jitter(0.3), z + jitter(0.3), y);
					break;
				case null:
					// Tufts of long grass sprinkled over the open meadow.
					if (tile.ground === "grass" && !isBlockedAt(x, z) && random() < 0.14) {
						batch.add(sprites.tuft, x + jitter(0.7), z + jitter(0.7), y);
					}
			}
		});
	});

	// Woods close off the view past the edges of the map, but do not stand right in front of the hero.
	for (let tz = -SCENERY_MARGIN; tz < MAP_DEPTH + SCENERY_MARGIN; tz++) {
		for (let tx = -SCENERY_MARGIN; tx < MAP_WIDTH + SCENERY_MARGIN; tx++) {
			const beyond = Math.max(-tx, tx - MAP_WIDTH + 1, -tz, tz - MAP_DEPTH + 1);
			const ground = sceneryAt(tx, tz)?.ground;
			if (beyond > 2 && (ground === "grass" || ground === "cliff") && random() < 0.3) {
				plantTree(random() < 0.45, tx, tz);
			}
		}
	}

	for (const prop of PROPS) {
		const { x, z } = tileCenter(prop.tx, prop.tz);
		batch.add(sprites[prop.kind], x, z + 0.1, groundHeight(prop.tx, prop.tz));
	}
	// The stone doorway that leads down into the dungeon.
	const entrance = tileCenter(DUNGEON_ENTRANCE.tx, DUNGEON_ENTRANCE.tz);
	batch.add(sprites.entrance, entrance.x, entrance.z, groundHeight(DUNGEON_ENTRANCE.tx, DUNGEON_ENTRANCE.tz));

	// Street lamps: the glass shines through a glow mask, and each lamp carries a real light.
	const lampMaterials = createSpriteMaterials(sprites.lamp.texture);
	lampMaterials.material.emissive = new Color(0xffd27a);
	lampMaterials.material.emissiveMap = sprites.lamp.glow;
	lampMaterials.material.emissiveIntensity = 0;
	const lampLights = LAMPS.map((lamp) => {
		const { x, z } = tileCenter(lamp.tx, lamp.tz);
		const y = groundHeight(lamp.tx, lamp.tz);
		batch.add(sprites.lamp, x, z, y);
		// Linear falloff, and a position in front of the lantern: with physical (inverse-square)
		// falloff the post right beside the light would be blown out before the ground was lit.
		const light = new PointLight(WARM_LIGHT, 0, 9, 1);
		light.position.set(x, y + sprites.lamp.height + 0.2, z + 0.6);
		object.add(light);
		return light;
	});

	object.add(
		batch.build((sprite) => (sprite === sprites.lamp ? lampMaterials : createSpriteMaterials(sprite.texture))),
	);

	const houses = createHouses(art, HOUSES);
	const campfire = createCampfire(art);
	const firePosition = tileCenter(CAMPFIRE.tx, CAMPFIRE.tz);
	campfire.group.position.set(firePosition.x, groundHeight(CAMPFIRE.tx, CAMPFIRE.tz), firePosition.z);
	const sunRays = createSunRays(sprites.lightRay);
	const fireflies = createFireflies(random);
	object.add(houses.object, campfire.group, sunRays.group, fireflies.points);

	return {
		object,
		update(_deltaSec, elapsedSec, night) {
			houses.update(night);
			lampMaterials.material.emissiveIntensity = 0.4 + night * 2.6;
			for (const light of lampLights) light.intensity = night * 3.2;
			campfire.update(elapsedSec, night);
			sunRays.update(elapsedSec, night);
			fireflies.update(elapsedSec, night);
		},
	};
}

function createCampfire(art: Art): { group: Group; update(elapsedSec: number, night: number): void } {
	const group = new Group();
	const fire = art.sprites.campfire;
	// The fire is drawn brighter than white and ignores the scene's lights, so it glows at night.
	const material = new MeshBasicMaterial({ map: fire.texture, alphaTest: 0.5, side: DoubleSide });
	material.color.setScalar(1.3);
	const mesh = new Mesh(createSpriteGeometry(fire.width, fire.height), material);
	group.add(mesh);

	// Slightly above and in front of the flame, so it lights the faces of sprites standing around it.
	const light = new PointLight(0xff8a3c, 0, 9, 1);
	light.position.set(0, 1.1, 0.5);
	group.add(light);

	return {
		group,
		update(elapsedSec, night) {
			const flicker = 0.85 + Math.sin(elapsedSec * 11) * 0.08 + Math.sin(elapsedSec * 23.7) * 0.07;
			light.intensity = (1.2 + night * 3) * flicker;
			mesh.scale.y = 1 + Math.sin(elapsedSec * 9) * 0.03;
		},
	};
}

/**
 * Slanted beams of sunlight, drawn as large see-through sprites that add their brightness to
 * whatever is behind them. They fade slowly in and out, and disappear at night.
 */
function createSunRays(ray: SpriteArt): { group: Group; update(elapsedSec: number, night: number): void } {
	const group = new Group();
	const spots = [
		{ tx: 5, tz: 12, scale: 3 },
		{ tx: 14, tz: 6, scale: 3.4 },
		{ tx: 22, tz: 12, scale: 2.8 },
		{ tx: 29, tz: 7, scale: 3.4 },
		{ tx: 35, tz: 17, scale: 2.6 },
		{ tx: 19, tz: 18, scale: 2.8 },
		{ tx: 27, tz: 21, scale: 2.6 },
		{ tx: 24, tz: 28, scale: 2.4 },
		{ tx: 44, tz: 20, scale: 2.8 },
		{ tx: 49, tz: 14, scale: 3 },
		{ tx: 57, tz: 19, scale: 3 },
		{ tx: 66, tz: 16, scale: 3.2 },
		{ tx: 62, tz: 29, scale: 2.8 },
	];
	// The beam in the picture slants down to the right, away from the sun on the left.
	const geometry = new PlaneGeometry(ray.width, ray.height);
	geometry.translate(0, ray.height / 2, 0);
	const beams = spots.map((spot, index) => {
		const material = new MeshBasicMaterial({
			map: ray.texture,
			color: 0xffe2a8,
			transparent: true,
			opacity: 0,
			blending: AdditiveBlending,
			depthWrite: false,
			fog: false,
			side: DoubleSide,
		});
		const mesh = new Mesh(geometry, material);
		const { x, z } = tileCenter(spot.tx, spot.tz);
		mesh.position.set(x, groundHeight(spot.tx, spot.tz), z);
		mesh.scale.set(spot.scale, spot.scale, 1);
		group.add(mesh);
		return { material, phase: index * 1.9 };
	});

	return {
		group,
		update(elapsedSec, night) {
			const daylight = (1 - night) ** 2;
			group.visible = daylight > 0.01;
			for (const { material, phase } of beams) {
				material.opacity = 0.16 * daylight * (0.65 + 0.35 * Math.sin(elapsedSec * 0.45 + phase));
			}
		},
	};
}

/** Small glowing motes: pale dust by day, fireflies by night. */
function createFireflies(random: () => number): {
	points: Points;
	update(elapsedSec: number, night: number): void;
} {
	const count = 300;
	const origins = new Float32Array(count * 3);
	for (let i = 0; i < count; i++) {
		const x = (random() - 0.5) * MAP_WIDTH;
		const z = (random() - 0.5) * MAP_DEPTH;
		origins[i * 3] = x;
		// They drift a little above whatever ground is under them.
		origins[i * 3 + 1] = heightAt(x, z) + 0.4 + random() * 2.2;
		origins[i * 3 + 2] = z;
	}
	const positions = new BufferAttribute(new Float32Array(origins), 3);
	const geometry = new BufferGeometry();
	geometry.setAttribute("position", positions);
	const material = new PointsMaterial({
		size: 0.09,
		transparent: true,
		depthWrite: false,
		blending: AdditiveBlending,
	});
	const dayColor = new Color(0xfff6d8);
	const nightColor = new Color(0xc8ff7a);

	return {
		points: new Points(geometry, material),
		update(elapsedSec, night) {
			for (let i = 0; i < count; i++) {
				const phase = i * 1.7;
				positions.setXYZ(
					i,
					(origins[i * 3] ?? 0) + Math.sin(elapsedSec * 0.35 + phase) * 0.7,
					(origins[i * 3 + 1] ?? 0) + Math.sin(elapsedSec * 0.6 + phase * 2) * 0.25,
					(origins[i * 3 + 2] ?? 0) + Math.cos(elapsedSec * 0.28 + phase) * 0.7,
				);
			}
			positions.needsUpdate = true;
			material.color
				.copy(dayColor)
				.lerp(nightColor, night)
				.multiplyScalar(1 + night * 1.5);
			material.opacity = 0.25 + night * 0.7;
		},
	};
}
