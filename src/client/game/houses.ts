import {
	BoxGeometry,
	Color,
	DoubleSide,
	Group,
	MathUtils,
	Mesh,
	MeshLambertMaterial,
	PlaneGeometry,
	Shape,
	ShapeGeometry,
	type BufferGeometry,
	type Material,
	type Texture,
} from "three";
import type { Art } from "./art.ts";
import { EAVES, JETTY, ROOF_PITCH, STOREY_HEIGHT, VERGE, type HouseDef } from "./house.ts";
import { groundHeight, MAP_DEPTH, MAP_WIDTH } from "./map.ts";
import { repeated } from "./texture.ts";

// Houses are real 3D models: boxes for the walls and a gabled roof, covered with pixel-art
// textures. The sun throws their shadows across the street, and the windows glow at night.

const ROOF_THICKNESS = 0.12;
/** Gap that keeps doors and windows from flickering against the wall behind them. */
const SURFACE_GAP = 0.02;
const TIMBER_COLOR = 0x4a2f1c;
const WINDOW_LIGHT = 0xffc56b;
/** Dulls the walls and the roof of a house that has stood empty for years. */
const FADED = 0x8f8a78;

export interface Houses {
	object: Group;
	/** night: 0 = full day, 1 = full night. */
	update(night: number): void;
}

/** Box face order is +x, -x, +y, -y, +z, -z: the walls on either hand, then top and bottom, then front and back. */
function wallMaterials(texture: Texture, width: number, depth: number, cap: Material, color: number): Material[] {
	const longSide = new MeshLambertMaterial({ map: repeated(texture, width, 1), color });
	const shortSide = new MeshLambertMaterial({ map: repeated(texture, depth, 1), color });
	return [shortSide, shortSide, cap, cap, longSide, longSide];
}

function solid(geometry: BufferGeometry, material: Material | Material[]): Mesh {
	const mesh = new Mesh(geometry, material);
	mesh.castShadow = true;
	mesh.receiveShadow = true;
	return mesh;
}

export function createHouses(art: Art, houses: readonly HouseDef[]): Houses {
	const object = new Group();
	const { tiles, sprites } = art;

	const timber = new MeshLambertMaterial({ color: TIMBER_COLOR });
	const doorMaterial = new MeshLambertMaterial({ map: sprites.door.texture });
	const step = new MeshLambertMaterial({ map: repeated(art.ground.cobble, 0.5, 0.15) });
	// Every window shares one material, so one number lights them all at night.
	const windowMaterial = new MeshLambertMaterial({
		map: sprites.window.texture,
		alphaTest: 0.5,
		emissive: new Color(WINDOW_LIGHT),
		emissiveMap: sprites.window.glow,
		emissiveIntensity: 0,
	});
	const doorGeometry = new PlaneGeometry(sprites.door.width, sprites.door.height);
	const windowGeometry = new PlaneGeometry(sprites.window.width, sprites.window.height);
	// The gable is drawn in world units, and the wall texture is one unit wide and one storey tall.
	const gableTexture = repeated(tiles.wallUpper, 1, 1 / STOREY_HEIGHT);
	const gableMaterial = new MeshLambertMaterial({ map: gableTexture, side: DoubleSide });
	const fadedGable = new MeshLambertMaterial({ map: gableTexture, side: DoubleSide, color: FADED });
	// Behind the windows of an empty house it is always dark.
	const darkWindow = new MeshLambertMaterial({ map: sprites.window.texture, alphaTest: 0.5, color: 0x3a3a3e });

	function createRoof(house: HouseDef, wallWidth: number, wallDepth: number): { roof: Group; height: number } {
		// Built with the ridge along x, then turned if the house wants its gable to face the camera.
		const length = (house.ridge === "x" ? wallWidth : wallDepth) + VERGE * 2;
		const span = house.ridge === "x" ? wallDepth : wallWidth;
		const height = (span / 2) * Math.tan(ROOF_PITCH);
		const slopeLength = (span / 2 + EAVES) / Math.cos(ROOF_PITCH);

		const tint = house.vacant === true ? FADED : 0xffffff;
		const roof = new Group();
		const tilesTexture = repeated(house.roof === "slate" ? tiles.roofSlate : tiles.roofTerracotta, length, slopeLength);
		const tilesMaterial = new MeshLambertMaterial({ map: tilesTexture, color: tint });
		const slopeGeometry = new BoxGeometry(length, ROOF_THICKNESS, slopeLength);
		for (const turn of [0, Math.PI]) {
			// The top face of the box carries the tiles: the image's upper edge lies along the ridge.
			const slope = solid(slopeGeometry, [timber, timber, tilesMaterial, timber, timber, timber]);
			slope.rotation.x = ROOF_PITCH;
			slope.position.set(
				0,
				height - (Math.sin(ROOF_PITCH) * slopeLength) / 2 + ROOF_THICKNESS / 2,
				(Math.cos(ROOF_PITCH) * slopeLength) / 2,
			);
			const side = new Group();
			side.rotation.y = turn;
			side.add(slope);
			roof.add(side);
		}
		const ridge = solid(new BoxGeometry(length + 0.04, 0.14, 0.22), timber);
		ridge.position.y = height + ROOF_THICKNESS / 2;
		roof.add(ridge);

		const triangle = new Shape();
		triangle.moveTo(-span / 2, 0);
		triangle.lineTo(span / 2, 0);
		triangle.lineTo(0, height);
		triangle.closePath();
		const gableGeometry = new ShapeGeometry(triangle);
		for (const end of [-1, 1]) {
			const gable = solid(gableGeometry, house.vacant === true ? fadedGable : gableMaterial);
			gable.rotation.y = (end * Math.PI) / 2;
			gable.position.x = end * (length / 2 - VERGE);
			roof.add(gable);
		}

		if (house.ridge === "z") roof.rotation.y = Math.PI / 2;
		return { roof, height };
	}

	for (const house of houses) {
		const group = new Group();
		// A house stands on its terrace. From here on, positions are relative to the centre of the footprint.
		group.position.set(
			house.x - MAP_WIDTH / 2,
			groundHeight(Math.floor(house.x), Math.floor(house.z)),
			house.z - MAP_DEPTH / 2,
		);
		group.rotation.y = MathUtils.degToRad(house.turn);
		const tint = house.vacant === true ? FADED : 0xffffff;
		const frontZ = house.depth / 2;
		const tileX = (index: number) => -house.width / 2 + index + 0.5;

		const ground = solid(
			new BoxGeometry(house.width, STOREY_HEIGHT, house.depth),
			wallMaterials(tiles.wallGround, house.width, house.depth, timber, tint),
		);
		ground.position.y = STOREY_HEIGHT / 2;
		group.add(ground);

		let wallWidth = house.width;
		let wallDepth = house.depth;
		if (house.storeys === 2) {
			wallWidth += JETTY * 2;
			wallDepth += JETTY * 2;
			const upper = solid(
				new BoxGeometry(wallWidth, STOREY_HEIGHT, wallDepth),
				wallMaterials(tiles.wallUpper, house.width, house.depth, timber, tint),
			);
			upper.position.y = STOREY_HEIGHT * 1.5;
			// A beam runs around the house where the upper floor juts out.
			const beam = solid(new BoxGeometry(wallWidth + 0.06, 0.12, wallDepth + 0.06), timber);
			beam.position.y = STOREY_HEIGHT;
			group.add(upper, beam);
		}
		const wallTop = STOREY_HEIGHT * house.storeys;

		const { roof, height: roofHeight } = createRoof(house, wallWidth, wallDepth);
		roof.position.y = wallTop;
		group.add(roof);

		const chimneyHeight = roofHeight + 0.35;
		const chimney = solid(
			new BoxGeometry(0.45, chimneyHeight, 0.45),
			new MeshLambertMaterial({ map: repeated(tiles.rockWall, 0.5, chimneyHeight) }),
		);
		chimney.position.set(house.width / 4, wallTop + chimneyHeight / 2, -house.depth / 4);
		group.add(chimney);

		const door = new Mesh(doorGeometry, doorMaterial);
		door.position.set(tileX(house.door), sprites.door.height / 2, frontZ + SURFACE_GAP);
		door.receiveShadow = true;
		const doorstep = solid(new BoxGeometry(1.1, 0.08, 0.3), step);
		doorstep.position.set(tileX(house.door), 0.04, frontZ + 0.15);
		group.add(door, doorstep);

		// Windows flank the door, one tile apart, and repeat on the upper floor.
		for (let index = 0; index < house.width; index++) {
			if (Math.abs(index - house.door) % 2 !== 1) continue;
			for (let storey = 0; storey < house.storeys; storey++) {
				const pane = new Mesh(windowGeometry, house.vacant === true ? darkWindow : windowMaterial);
				pane.position.set(
					tileX(index),
					storey * STOREY_HEIGHT + 0.85,
					frontZ + (storey === 0 ? 0 : JETTY) + SURFACE_GAP,
				);
				pane.receiveShadow = true;
				group.add(pane);
			}
		}
		object.add(group);
	}

	return {
		object,
		update(night) {
			windowMaterial.emissiveIntensity = night * 2.4;
		},
	};
}
