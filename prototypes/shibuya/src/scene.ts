/// <reference types="vite/client" />
import {
	BufferGeometry,
	CanvasTexture,
	DirectionalLight,
	DoubleSide,
	Float32BufferAttribute,
	Fog,
	HemisphereLight,
	LinearFilter,
	LinearMipmapLinearFilter,
	Mesh,
	MeshLambertMaterial,
	NearestFilter,
	PlaneGeometry,
	Scene,
	SRGBColorSpace,
	Texture,
	Uint32BufferAttribute,
	Vector2,
	Vector3,
} from "three";
import { Actor } from "../../../src/client/game/Actor.ts";
import { KIT_PIXELS_PER_UNIT } from "../../../src/client/game/art.ts";
import knightUrl from "../../../src/client/assets/kit/knight.png";
import { buildingOcclusion } from "./occlusion.ts";
import { readBuildings, readGround } from "./shared/chunkFormat.ts";
import type { BuildingInfo } from "./shared/chunkFormat.ts";
import type { ChunkDirectory } from "./shared/dataSource.ts";
import type { Vec3 } from "./shared/geo.ts";
import { groundHeight, type WalkGrid } from "./shared/walk.ts";

const SKY_TOP = "#659cce";
const HORIZON = "#e4edf2";
const SKY_ROWS = 64;
const FOG_NEAR_FACTOR = 1.6;
const FOG_FAR_FACTOR = 5;
// Raise diffuse daylight while leaving headroom for the lightest sidewalk texels.
const HEMISPHERE = { sky: 0xe5f0ff, ground: 0xdad1c4, intensity: 2.6 };
const SUN = { color: 0xfff5e8, intensity: 3.5, offset: new Vector3(-32, 27, 24) };
const CONTACT_SHADOW = { radius: 0.68, inner: 0.18, opacity: 0.42 };

function skyTexture(): Texture {
	const image = document.createElement("canvas");
	image.width = 1;
	image.height = SKY_ROWS;
	const context = image.getContext("2d");
	if (!context) throw new Error("空のグラデーションを作れません");
	const gradient = context.createLinearGradient(0, 0, 0, SKY_ROWS);
	gradient.addColorStop(0, SKY_TOP);
	gradient.addColorStop(1, HORIZON);
	context.fillStyle = gradient;
	context.fillRect(0, 0, image.width, image.height);
	const map = new CanvasTexture(image);
	map.colorSpace = SRGBColorSpace;
	map.generateMipmaps = false;
	map.minFilter = LinearFilter;
	return map;
}

function contactShadow(material: MeshLambertMaterial) {
	const center = new Vector2();
	const strength = { value: 0 };
	material.onBeforeCompile = (shader) => {
		shader.uniforms["contactCenter"] = { value: center };
		shader.uniforms["contactStrength"] = strength;
		shader.vertexShader = shader.vertexShader
			.replace("#include <common>", "#include <common>\nvarying vec2 vGroundPoint;")
			.replace("#include <project_vertex>", "#include <project_vertex>\nvGroundPoint = transformed.xz;");
		shader.fragmentShader = shader.fragmentShader
			.replace(
				"#include <common>",
				`#include <common>
				varying vec2 vGroundPoint;
				uniform vec2 contactCenter;
				uniform float contactStrength;`,
			)
			.replace(
				"#include <opaque_fragment>",
				`float contactDistance = length(vGroundPoint - contactCenter);
				float contact = 1.0 - smoothstep(${CONTACT_SHADOW.inner}, ${CONTACT_SHADOW.radius}, contactDistance);
				outgoingLight *= 1.0 - contact * contactStrength;
				#include <opaque_fragment>`,
			);
	};
	return (x: number, z: number, enabled: boolean) => {
		center.set(x, z);
		strength.value = enabled ? CONTACT_SHADOW.opacity : 0;
	};
}

async function fetchAsset(url: string): Promise<Response> {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`${url} (HTTP ${response.status})`);
	return response;
}

async function loadImage(url: string): Promise<HTMLImageElement> {
	const image = new Image();
	image.crossOrigin = "anonymous";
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

async function loadManifest(directory: ChunkDirectory) {
	const url = directory + "chunk.json";
	const response = await fetch(url);
	const local = directory === "chunk/";
	if (local && response.status === 404) return null;
	if (!response.ok) throw new Error(`${url} (HTTP ${response.status})`);
	let data: unknown;
	try {
		data = await response.json();
	} catch (error) {
		// A static server may serve its HTML entry point for a missing chunk.
		if (local && error instanceof SyntaxError) return null;
		throw error;
	}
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
	// The loaded image supplies the atlas dimensions. Building display only needs the bounds.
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

export async function loadScene(directory: ChunkDirectory) {
	const manifest = await loadManifest(directory);
	if (!manifest) return null;
	const [buildingBytes, groundBytes, atlas, groundImage, knight] = await Promise.all([
		fetchAsset(directory + "buildings.bin").then((response) => response.arrayBuffer()),
		fetchAsset(directory + "ground.bin").then((response) => response.arrayBuffer()),
		loadImage(directory + "atlas.png"),
		loadImage(directory + "ground.png"),
		loadImage(knightUrl),
	]);
	const { bounds, grid, metersPerUnit } = manifest;
	const walkMap = { grid, metersPerUnit, ground: readGround(new Uint8Array(groundBytes), grid) };
	const scene = new Scene();
	// The background and fog share an sRGB horizon. Three converts both to linear for the post buffer.
	scene.background = skyTexture();
	const fog = new Fog(HORIZON);
	scene.fog = fog;
	const body = { width: knight.width / (4 * KIT_PIXELS_PER_UNIT), height: knight.height / (4 * KIT_PIXELS_PER_UNIT) };
	const walls = new MeshLambertMaterial({ map: texture(atlas, true), side: DoubleSide });
	const updateOcclusion = buildingOcclusion(walls, bounds, body);
	const buildings = new Mesh(buildingGeometry(buildingBytes, bounds.length), walls);
	buildings.castShadow = true;
	buildings.receiveShadow = true;
	const groundMaterial = new MeshLambertMaterial({ map: texture(groundImage, false) });
	const updateContactShadow = contactShadow(groundMaterial);
	const ground = new Mesh(groundGeometry(walkMap), groundMaterial);
	ground.receiveShadow = true;
	const hero = new Actor(knight);

	const sky = new HemisphereLight(HEMISPHERE.sky, HEMISPHERE.ground, HEMISPHERE.intensity);
	const sun = new DirectionalLight(SUN.color, SUN.intensity);
	sun.position.copy(SUN.offset);
	sun.shadow.mapSize.set(1024, 1024);
	Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 105 });
	sun.shadow.camera.updateProjectionMatrix();
	sun.shadow.bias = -0.00025;
	sun.shadow.normalBias = 0.05;
	scene.add(ground, buildings, hero.object, sky, sun, sun.target);

	const updateAtmosphere = (distance: number, x: number, y: number, z: number, shadows: boolean) => {
		fog.near = distance * FOG_NEAR_FACTOR;
		fog.far = distance * FOG_FAR_FACTOR;
		updateContactShadow(x, z, !shadows);
		if (shadows) {
			sun.target.position.set(x, y, z);
			sun.position.copy(sun.target.position).add(SUN.offset);
		}
	};
	return { scene, hero, bodyHeight: body.height, sun, sky, walkMap, updateOcclusion, updateAtmosphere };
}
