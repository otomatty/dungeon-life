/// <reference types="vite/client" />
import {
	BufferGeometry,
	Color,
	DirectionalLight,
	DoubleSide,
	Float32BufferAttribute,
	HemisphereLight,
	LinearMipmapLinearFilter,
	Mesh,
	MeshLambertMaterial,
	NearestFilter,
	PlaneGeometry,
	Scene,
	SRGBColorSpace,
	Texture,
	Uint32BufferAttribute,
} from "three";
import { Actor } from "../../../src/client/game/Actor.ts";
import { KIT_PIXELS_PER_UNIT } from "../../../src/client/game/art.ts";
import knightUrl from "../../../src/client/assets/kit/knight.png";
import { buildingOcclusion } from "./occlusion.ts";
import { readBuildings, readGround } from "./shared/chunkFormat.ts";
import type { BuildingInfo } from "./shared/chunkFormat.ts";
import type { Vec3 } from "./shared/geo.ts";
import { groundHeight, type WalkGrid } from "./shared/walk.ts";

const CHUNK = "/chunk/";

async function fetchAsset(file: string): Promise<Response> {
	const response = await fetch(CHUNK + file);
	if (!response.ok) throw new Error(`${file} (HTTP ${response.status})`);
	return response;
}

async function loadImage(url: string): Promise<HTMLImageElement> {
	const image = new Image();
	image.src = url;
	try {
		await image.decode();
	} catch (error) {
		throw new Error(`${url} の画像を読み込めません`, { cause: error });
	}
	return image;
}

function isVec3(value: unknown): value is Vec3 {
	return Array.isArray(value) && value.length === 3 && value.every((component) => Number.isFinite(component));
}

function readBounds(entry: unknown): BuildingInfo["bounds"] {
	if (typeof entry === "object" && entry !== null && "bounds" in entry) {
		const { bounds } = entry;
		if (typeof bounds === "object" && bounds !== null && "min" in bounds && "max" in bounds) {
			const { min, max } = bounds;
			if (isVec3(min) && isVec3(max) && min[0] <= max[0] && min[1] <= max[1] && min[2] <= max[2]) {
				return { min, max };
			}
		}
	}
	throw new Error("chunk.json の建物の外接箱が不正です");
}

async function loadManifest() {
	const response = await fetchAsset("chunk.json");
	const data: unknown = await response.json();
	if (
		typeof data !== "object" ||
		data === null ||
		!("version" in data && "metersPerUnit" in data && "grid" in data) ||
		data.version !== 1 ||
		typeof data.metersPerUnit !== "number" ||
		!Number.isFinite(data.metersPerUnit) ||
		data.metersPerUnit <= 0
	) {
		throw new Error("chunk.json の座標設定が不正です");
	}
	const { grid, metersPerUnit } = data;
	if (
		typeof grid !== "object" ||
		grid === null ||
		!("minEast" in grid && "maxNorth" in grid && "width" in grid && "height" in grid && "cellMeters" in grid) ||
		grid.cellMeters !== 1 ||
		typeof grid.minEast !== "number" ||
		!Number.isFinite(grid.minEast) ||
		typeof grid.maxNorth !== "number" ||
		!Number.isFinite(grid.maxNorth) ||
		typeof grid.width !== "number" ||
		!Number.isInteger(grid.width) ||
		grid.width <= 0 ||
		typeof grid.height !== "number" ||
		!Number.isInteger(grid.height) ||
		grid.height <= 0
	) {
		throw new Error("chunk.json の地面の格子が不正です");
	}
	const { minEast, maxNorth, width, height } = grid;
	if (!("buildings" in data) || !Array.isArray(data.buildings) || data.buildings.length === 0) {
		throw new Error("chunk.json の建物一覧が不正です");
	}
	const bounds = data.buildings.map(readBounds);
	return { grid: { minEast, maxNorth, width, height }, metersPerUnit, bounds };
}

function texture(image: HTMLImageElement, mipmaps: boolean): Texture {
	const map = new Texture(image);
	map.colorSpace = SRGBColorSpace;
	// Both source textures use UVs measured from the top left.
	map.flipY = false;
	map.magFilter = NearestFilter;
	map.minFilter = mipmaps ? LinearMipmapLinearFilter : NearestFilter;
	map.generateMipmaps = mipmaps;
	map.needsUpdate = true;
	return map;
}

function buildingGeometry(bytes: ArrayBuffer, buildingCount: number): BufferGeometry {
	const vertices = readBuildings(new Uint8Array(bytes));
	if (vertices.length === 0 || vertices.length % 3 !== 0) throw new Error("buildings.bin の三角形が不正です");
	const geometry = new BufferGeometry();
	const positions = new Float32BufferAttribute(vertices.length * 3, 3);
	const normals = new Float32BufferAttribute(vertices.length * 3, 3);
	const uvs = new Float32BufferAttribute(vertices.length * 2, 2);
	const ids = new Uint32BufferAttribute(vertices.length, 1);
	for (const [index, vertex] of vertices.entries()) {
		if (vertex.building >= buildingCount) throw new Error("buildings.bin の建物番号が不正です");
		positions.setXYZ(index, ...vertex.position);
		normals.setXYZ(index, ...vertex.normal);
		uvs.setXY(index, ...vertex.uv);
		ids.setX(index, vertex.building);
	}
	geometry.setAttribute("position", positions);
	geometry.setAttribute("normal", normals);
	geometry.setAttribute("uv", uvs);
	geometry.setAttribute("buildingId", ids);
	return geometry;
}

function groundGeometry(map: WalkGrid): PlaneGeometry {
	const { grid, metersPerUnit } = map;
	const width = grid.width / metersPerUnit;
	const depth = grid.height / metersPerUnit;
	const geometry = new PlaneGeometry(width, depth, Math.ceil(grid.width / 2), Math.ceil(grid.height / 2));
	geometry.rotateX(-Math.PI / 2);
	geometry.translate(grid.minEast / metersPerUnit + width / 2, 0, -grid.maxNorth / metersPerUnit + depth / 2);
	const position = geometry.getAttribute("position");
	const uv = geometry.getAttribute("uv");
	for (let i = 0; i < position.count; i++) {
		position.setY(i, groundHeight(map, { x: position.getX(i), z: position.getZ(i) }));
		uv.setY(i, 1 - uv.getY(i));
	}
	geometry.computeVertexNormals();
	return geometry;
}

export async function loadScene() {
	const [manifest, buildingBytes, groundBytes, atlas, groundImage, knight] = await Promise.all([
		loadManifest(),
		fetchAsset("buildings.bin").then((response) => response.arrayBuffer()),
		fetchAsset("ground.bin").then((response) => response.arrayBuffer()),
		loadImage(CHUNK + "atlas.png"),
		loadImage(CHUNK + "ground.png"),
		loadImage(knightUrl),
	]);
	const { bounds, grid, metersPerUnit } = manifest;
	const walkMap = { grid, metersPerUnit, ground: readGround(new Uint8Array(groundBytes), grid) };
	const scene = new Scene();
	scene.background = new Color(0xa2bed1);
	const walls = new MeshLambertMaterial({ map: texture(atlas, true), side: DoubleSide });
	const updateOcclusion = buildingOcclusion(walls, bounds);
	const buildings = new Mesh(buildingGeometry(buildingBytes, bounds.length), walls);
	buildings.castShadow = true;
	buildings.receiveShadow = true;
	const ground = new Mesh(groundGeometry(walkMap), new MeshLambertMaterial({ map: texture(groundImage, false) }));
	ground.receiveShadow = true;
	const hero = new Actor(knight);
	const chestHeight = (knight.height / (4 * KIT_PIXELS_PER_UNIT)) * 0.62;

	const sky = new HemisphereLight(0xfff8ef, 0x98a7b4, 1.65);
	const sun = new DirectionalLight(0xffecd5, 2);
	sun.position.set(-32, 55, 24);
	sun.shadow.mapSize.set(1024, 1024);
	Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 105 });
	sun.shadow.camera.updateProjectionMatrix();
	sun.shadow.bias = -0.00025;
	sun.shadow.normalBias = 0.05;
	scene.add(ground, buildings, hero.object, sky, sun, sun.target);
	return { scene, hero, chestHeight, sun, walkMap, updateOcclusion };
}
