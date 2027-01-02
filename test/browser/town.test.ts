import {
	BufferGeometry,
	Color,
	InstancedMesh,
	Matrix4,
	Mesh,
	MeshBasicMaterial,
	MeshLambertMaterial,
	OrthographicCamera,
	PerspectiveCamera,
	Raycaster,
	Scene,
	Vector3,
	WebGLRenderer,
	type Object3D,
} from "three";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { Effect, EffectPass } from "postprocessing";
import { Actor } from "../../src/client/game/Actor.ts";
import { createHouses } from "../../src/client/game/houses.ts";
import { Farm } from "../../src/client/game/farm.ts";
import { FarmView } from "../../src/client/game/farmView.ts";
import { DayNight } from "../../src/client/game/lighting.ts";
import { houseTopAt } from "../../src/client/game/house.ts";
import {
	COMPOST,
	heightAt,
	HOUSES,
	LAND,
	MAP_DEPTH,
	MAP_WIDTH,
	SCENERY_MARGIN,
	STEP_HEIGHT,
	tileCenter,
	WATER_DEPTH,
	YARD,
} from "../../src/client/game/map.ts";
import { createPostProcessing, type PostProcessing } from "../../src/client/game/post.ts";
import { createProps } from "../../src/client/game/props.ts";
import { Stores } from "../../src/client/game/stores.ts";
import { createTerrain } from "../../src/client/game/terrain.ts";
import { VillageView } from "../../src/client/game/villageView.ts";
import { VALLEY } from "../valley.ts";
import { art } from "./dungeonView.ts";

// 町の組み立て。描画の細部ではなく、「例外なく組み上がる」「数が合う」「夜と昼で値が動く」を確かめる。

let loadedArt: Awaited<ReturnType<typeof art>>;
let renderer: WebGLRenderer | null = null;

beforeAll(async () => {
	loadedArt = await art();
});

afterEach(() => {
	renderer?.dispose();
	renderer?.forceContextLoss();
	renderer = null;
	vi.restoreAllMocks();
});

/** 組み上がった物の中のメッシュの数。 */
function meshCount(root: Object3D): number {
	let count = 0;
	root.traverse((child) => {
		if (child instanceof Mesh) count++;
	});
	return count;
}

/** 窓の光り具合。窓の材質だけが、光る部分の絵(emissiveMap)を持つ。 */
function windowGlow(root: Object3D): number[] {
	const found: number[] = [];
	root.traverse((child) => {
		if (!(child instanceof Mesh)) return;
		const material: unknown = child.material;
		if (material instanceof MeshLambertMaterial && material.emissiveMap !== null)
			found.push(material.emissiveIntensity);
	});
	return found;
}

/** すべての材質のうち、いちばん強く自分で光っているものの明るさ。光る絵があるかどうかでは選ばない。 */
function strongestLight(root: Object3D): number {
	let strongest = 0;
	root.traverse((child) => {
		if (!(child instanceof Mesh)) return;
		const own: unknown = child.material;
		const materials: readonly unknown[] = Array.isArray(own) ? own : [own];
		for (const material of materials) {
			if (!(material instanceof MeshLambertMaterial)) continue;
			const { r, g, b } = material.emissive;
			strongest = Math.max(strongest, Math.max(r, g, b) * material.emissiveIntensity);
		}
	});
	return strongest;
}

/** まとめて描かれる絵それぞれの、コピーの数。 */
function batchSizes(root: Object3D): number[] {
	const sizes: number[] = [];
	root.traverse((child) => {
		if (child instanceof InstancedMesh) sizes.push(child.count);
	});
	return sizes;
}

/** 真上から見て、その地点でいちばん高い面の高さ。何もなければ null。 */
function topAt(root: Object3D, x: number, z: number): number | null {
	const [hit] = new Raycaster(new Vector3(x, 30, z), new Vector3(0, -1, 0)).intersectObject(root, true);
	return hit?.point.y ?? null;
}

describe("the terrain", () => {
	it("is drawn at the height people walk on, tile by tile", () => {
		const { object } = createTerrain(loadedArt);
		object.updateMatrixWorld(true);
		for (let tz = 0; tz < MAP_DEPTH; tz += 3) {
			for (let tx = tz % 2; tx < MAP_WIDTH; tx += 2) {
				const { x, z } = tileCenter(tx, tz);
				const ground = LAND[tz]?.[tx]?.ground;
				// 欄干や杭は板の上に立つので、少しずらした点を見る。
				const top = topAt(object, x + 0.05, z + 0.05);
				const expected = heightAt(x + 0.05, z + 0.05) - (ground === "water" ? WATER_DEPTH : 0);
				if (top === null) throw new Error(`マス (${tx}, ${tz}) に地面がありません。`);
				// 階段は細かい段で描くので、なだらかな坂との差が 1 段分まで出る。
				const tolerance = ground === "stairs" ? STEP_HEIGHT / 2 : 0.02;
				expect(Math.abs(top - expected), `マス (${tx}, ${tz})`).toBeLessThanOrEqual(tolerance);
			}
		}
	});

	it("goes on past the edges of the map, so the view never ends in empty space", () => {
		const { object } = createTerrain(loadedArt);
		object.updateMatrixWorld(true);
		const east = MAP_WIDTH / 2;
		const south = MAP_DEPTH / 2;
		const beyond = SCENERY_MARGIN - 0.5;
		for (const [x, z] of [
			[-east - beyond, 0],
			[east + beyond, 0],
			[0, -south - beyond],
			[0, south + beyond],
		] as const) {
			expect(topAt(object, x, z), `(${x}, ${z})`).not.toBeNull();
			expect(topAt(object, x + Math.sign(x), z + Math.sign(z)), `(${x}, ${z}) の外`).toBeNull();
		}
	});

	it("is built from the map and can scroll its river", () => {
		const terrain = createTerrain(loadedArt);
		expect(meshCount(terrain.object)).toBeGreaterThan(0);
		expect(() => {
			terrain.update(0.016);
		}).not.toThrow();
	});
});

describe("the houses", () => {
	it("stand one to a house of the map", () => {
		expect(createHouses(loadedArt, HOUSES).object.children).toHaveLength(HOUSES.length);
	});

	it("are built for any number of houses, even none", () => {
		expect(createHouses(loadedArt, []).object.children).toHaveLength(0);
		expect(createHouses(loadedArt, HOUSES.slice(0, 1)).object.children).toHaveLength(1);
	});

	it("light their windows at night and darken them by day", () => {
		const houses = createHouses(loadedArt, HOUSES);
		const glow = () => windowGlow(houses.object);
		houses.update(0);
		expect(glow().length).toBeGreaterThan(0);
		expect(Math.max(...glow())).toBe(0);
		houses.update(0.5);
		const dusk = Math.max(...glow());
		houses.update(1);
		expect(dusk).toBeGreaterThan(0);
		expect(Math.max(...glow())).toBeGreaterThan(dusk);
	});

	it("stand as high and as wide as the rules for hiding people assume", () => {
		const { object } = createHouses(loadedArt, HOUSES);
		object.updateMatrixWorld(true);
		for (const house of HOUSES) {
			const base = heightAt(house.x - MAP_WIDTH / 2, house.z - MAP_DEPTH / 2);
			for (let dx = -2.75; dx <= 2.75; dx += 0.5) {
				for (let dz = -2.75; dz <= 2.75; dz += 0.5) {
					const expected = houseTopAt(house, house.x + dx, house.z + dz);
					if (expected === 0) continue;
					const top = topAt(object, house.x + dx - MAP_WIDTH / 2, house.z + dz - MAP_DEPTH / 2);
					if (top === null) throw new Error(`(${house.x + dx}, ${house.z + dz}) に屋根がありません。`);
					// 模型の屋根には厚みがあり、煙突も立つ。計算より低いことはない。
					expect(top - base, `(${house.x + dx}, ${house.z + dz})`).toBeGreaterThan(expected - 0.05);
					expect(top - base, `(${house.x + dx}, ${house.z + dz})`).toBeLessThan(expected + 1.2);
				}
			}
		}
	});

	it("show no light in a house where nobody lives", () => {
		const vacant = HOUSES.filter((house) => house.vacant === true);
		expect(vacant).toHaveLength(1);
		const empty = createHouses(loadedArt, vacant);
		empty.update(1);
		expect(strongestLight(empty.object)).toBe(0);
		// 人の住む家は、同じ調べ方で光って見える。
		const lived = createHouses(loadedArt, HOUSES);
		lived.update(1);
		expect(strongestLight(lived.object)).toBeGreaterThan(0);
	});
});

describe("the props", () => {
	it("draw every kind of plant in batches, not one mesh for each", () => {
		const sizes = batchSizes(createProps(loadedArt, VALLEY).object);
		expect(sizes.length).toBeGreaterThan(0);
		expect(sizes.reduce((sum, size) => sum + size, 0)).toBeGreaterThan(sizes.length);
	});

	it("are built the same way every time", () => {
		expect(meshCount(createProps(loadedArt, VALLEY).object)).toBe(meshCount(createProps(loadedArt, VALLEY).object));
	});

	it("can be updated by day and by night", () => {
		const props = createProps(loadedArt, VALLEY);
		expect(() => {
			props.update(0.016, 1, 0);
			props.update(0.016, 2, 1);
		}).not.toThrow();
	});
});

/** 置き場と肥やしの山の絵(4 枚ずつ)のうち、見えているものの番号。 */
const heap = ({ object }: VillageView): number[] =>
	object.children
		.filter((child) => child instanceof Mesh && !(child instanceof InstancedMesh))
		.flatMap((child, index) => (child.visible ? [index] : []));

describe("the work of the village", () => {
	it("shows the grass in the yard growing into a heap, the last picture only once it is full", () => {
		const view = new VillageView(loadedArt);
		const stores = new Stores([]);
		const hands = { grass: 99 };
		const shown: number[][] = [];
		for (const more of [0, 1, 5, 5, 1]) {
			stores.put(YARD.id, "grass", more, hands);
			view.showStores(stores);
			shown.push(heap(view));
		}
		expect(shown).toEqual([
			[0, 4],
			[1, 4],
			[2, 4],
			[2, 4],
			[3, 4],
		]);
	});

	it("shows the compost growing too, though there is always room for more", () => {
		const view = new VillageView(loadedArt);
		const stores = new Stores([]);
		const shown = [1, 19, 1, 19, 500].map((more) => {
			stores.put(COMPOST.id, "grass", more, { grass: more });
			view.showStores(stores);
			return heap(view)[1];
		});
		expect(shown).toEqual([5, 6, 6, 7, 7]);
	});

	it("frames the land that is left to somebody, tile by tile", () => {
		const view = new VillageView(loadedArt);
		const marks = view.object.children.find((child) => child instanceof InstancedMesh);
		if (!(marks instanceof InstancedMesh)) throw new Error("目印の枠がありません。");
		expect(marks.count).toBe(0);
		const tiles = [
			{ tx: 48, tz: 25 },
			{ tx: 49, tz: 26 },
		];
		view.markTiles(tiles);
		expect(marks.count).toBe(2);
		const matrix = new Matrix4();
		marks.getMatrixAt(1, matrix);
		const place = new Vector3().setFromMatrixPosition(matrix);
		const { x, z } = tileCenter(49, 26);
		expect([place.x, place.z]).toEqual([x, z]);
		expect(place.y).toBeGreaterThan(heightAt(x, z));
		view.markTiles([...tiles]);
		view.markTiles([]);
		expect(marks.count).toBe(0);
	});

	it("lets someone bow down over their work, and stand up straight afterwards", () => {
		const actor = new Actor(loadedArt.characters.youngMan);
		const picture = actor.object.children[0];
		if (picture === undefined) throw new Error("人の絵がありません。");
		let lowest = 1;
		for (let step = 0; step < 20; step++) {
			actor.labour(0.05);
			lowest = Math.min(lowest, picture.scale.y);
		}
		expect(lowest).toBeLessThan(0.9);
		actor.update(0.05, true);
		expect(picture.scale.y).toBe(1);
	});
});

/** マス (tx, tz) の上に、消されずに描かれているコピーの数。立っている物(草木や岩)と、寝かせた地面に分けて数える。 */
function drawnOn(root: Object3D, tx: number, tz: number): { standing: number; ground: number } {
	const { x, z } = tileCenter(tx, tz);
	const matrix = new Matrix4();
	const place = new Vector3();
	const found = { standing: 0, ground: 0 };
	root.traverse((child) => {
		if (!(child instanceof InstancedMesh)) return;
		const geometry: unknown = child.geometry;
		if (!(geometry instanceof BufferGeometry)) return;
		geometry.computeBoundingBox();
		const flat = (geometry.boundingBox?.max.y ?? 0) < 0.01;
		for (let index = 0; index < child.count; index++) {
			child.getMatrixAt(index, matrix);
			place.setFromMatrixPosition(matrix);
			if (Math.abs(place.x - x) > 0.5 || Math.abs(place.z - z) > 0.5 || matrix.determinant() === 0) continue;
			found[flat ? "ground" : "standing"]++;
		}
	});
	return found;
}

/** 仕事をするマスを囲む枠。1 枚だけ、光を受けない材質で描く。 */
function markOf(root: Object3D): Object3D {
	const mark = root.children.find((child) => child instanceof Mesh && child.material instanceof MeshBasicMaterial);
	if (mark === undefined) throw new Error("目印の枠がありません。");
	return mark;
}

describe("the wasteland", () => {
	// (48, 25) には岩、(46, 25) には草だけがある。
	const ROCK = { tx: 48, tz: 25 };
	const WEEDS = { tx: 46, tz: 25 };

	it("is overgrown at first, with no cleared ground showing", () => {
		const { object } = new FarmView(loadedArt, VALLEY);
		VALLEY.forEach((row, tz) => {
			row.forEach((tile, tx) => {
				if (tile.ground !== "wild" || tile.deco === null) return;
				const { standing, ground } = drawnOn(object, tx, tz);
				expect(standing, `マス (${tx}, ${tz})`).toBeGreaterThan(0);
				expect(ground, `マス (${tx}, ${tz})`).toBe(0);
			});
		});
	});

	it("loses the weeds first and the rock after them", () => {
		const farm = new Farm(VALLEY);
		const view = new FarmView(loadedArt, VALLEY);
		const before = drawnOn(view.object, ROCK.tx, ROCK.tz);
		farm.work(ROCK.tx, ROCK.tz);
		view.showTile(farm, ROCK);
		const cut = drawnOn(view.object, ROCK.tx, ROCK.tz);
		expect(cut.ground).toBe(1);
		expect(cut.standing).toBeGreaterThan(0);
		expect(cut.standing).toBeLessThan(before.standing);
		farm.work(ROCK.tx, ROCK.tz);
		view.showTile(farm, ROCK);
		expect(drawnOn(view.object, ROCK.tx, ROCK.tz)).toEqual({ standing: 0, ground: 1 });
		expect(drawnOn(view.object, WEEDS.tx, WEEDS.tz).ground).toBe(0);
	});

	it("is shown as a save left it", () => {
		const farm = new Farm(VALLEY);
		farm.work(WEEDS.tx, WEEDS.tz);
		const view = new FarmView(loadedArt, VALLEY);
		view.show(farm);
		expect(drawnOn(view.object, WEEDS.tx, WEEDS.tz)).toEqual({ standing: 0, ground: 1 });
		expect(drawnOn(view.object, ROCK.tx, ROCK.tz).ground).toBe(0);
	});

	it("shows land opened during the game right up to the edge of the farm, from every side", () => {
		const farm = new Farm(VALLEY);
		const view = new FarmView(loadedArt, VALLEY);
		const scene = new Scene();
		scene.background = new Color(0xff00ff);
		scene.add(view.object);
		const gl = new WebGLRenderer();
		renderer = gl;
		gl.setSize(4, 4);
		// 真上から、ごく狭い所だけを見る。光を置かないので地面は黒く、何もない所は背景の色になる。
		const camera = new OrthographicCamera(-0.05, 0.05, 0.05, -0.05, 0.1, 20);
		const pixel = new Uint8Array(4);
		const isBare = ({ x, z }: { x: number; z: number }, up: Vector3): boolean => {
			camera.up.copy(up);
			camera.position.set(x, 10, z);
			camera.lookAt(x, 0, z);
			gl.render(scene, camera);
			const context = gl.getContext();
			context.readPixels(2, 2, 1, 1, context.RGBA, context.UNSIGNED_BYTE, pixel);
			return pixel[0] === 255;
		};
		// 遊び始めと同じく、手つかずの荒れ地を先に描いてから、全部のマスを開く。
		expect(isBare(tileCenter(ROCK.tx, ROCK.tz), new Vector3(0, 0, -1))).toBe(true);
		const corners: { x: number; z: number }[] = [];
		VALLEY.forEach((row, tz) => {
			row.forEach((tile, tx) => {
				if (tile.ground !== "wild" || tile.deco === null) return;
				while (farm.work(tx, tz) !== null);
				const { x, z } = tileCenter(tx, tz);
				for (const dx of [-0.4, 0.4]) for (const dz of [-0.4, 0.4]) corners.push({ x: x + dx, z: z + dz });
			});
		});
		view.show(farm);
		// 向きごとに、いちばん外にある角を見る。画面の上をその向きに合わせ、農場の残りを画面の下へ外す。
		const missing = Array.from({ length: 72 }, (_, step) => step * 5).filter((degrees) => {
			const angle = (degrees * Math.PI) / 180;
			const out = new Vector3(Math.cos(angle), 0, Math.sin(angle));
			const reach = ({ x, z }: { x: number; z: number }) => x * out.x + z * out.z;
			const outermost = corners.reduce((best, corner) => (reach(corner) > reach(best) ? corner : best));
			return isBare(outermost, out);
		});
		expect(missing).toEqual([]);
	});

	it("frames the tile to work on, and nothing when there is none", () => {
		const view = new FarmView(loadedArt, VALLEY);
		const mark = markOf(view.object);
		expect(mark.visible).toBe(false);
		view.mark(ROCK);
		expect(mark.visible).toBe(true);
		const { x, z } = tileCenter(ROCK.tx, ROCK.tz);
		expect([mark.position.x, mark.position.z]).toEqual([x, z]);
		expect(mark.position.y).toBeGreaterThan(heightAt(x, z));
		view.mark(null);
		expect(mark.visible).toBe(false);
	});
});

function sky() {
	const scene = new Scene();
	return { scene, sky: new DayNight(scene, 256) };
}

describe("day and night", () => {
	it("starts as day, with a background and fog", () => {
		const { scene, sky: dayNight } = sky();
		expect(dayNight.night).toBe(0);
		expect(scene.background).toBeInstanceOf(Color);
		expect(scene.fog).not.toBeNull();
	});

	it("eases towards night and stops there", () => {
		const { scene, sky: dayNight } = sky();
		const background = scene.background instanceof Color ? scene.background : new Color();
		const noon = background.clone();
		dayNight.setTimeOfDay("night");
		dayNight.update(0.4);
		expect(dayNight.night).toBeGreaterThan(0);
		expect(dayNight.night).toBeLessThan(1);
		dayNight.update(5);
		expect(dayNight.night).toBe(1);
		expect(background.equals(noon)).toBe(false);
		dayNight.update(5);
		expect(dayNight.night).toBe(1);
		dayNight.setTimeOfDay("day");
		dayNight.update(5);
		expect(dayNight.night).toBe(0);
		expect(background.equals(noon)).toBe(true);
	});

	it("changes at once when asked to", () => {
		const { sky: dayNight } = sky();
		dayNight.setTimeOfDay("night", true);
		expect(dayNight.night).toBe(1);
		dayNight.setTimeOfDay("day", true);
		expect(dayNight.night).toBe(0);
	});

	it("is darker underground, whatever the time of day", () => {
		const { scene, sky: dayNight } = sky();
		const background = scene.background instanceof Color ? scene.background : new Color();
		const noon = background.clone();
		dayNight.setUnderground(true);
		expect(background.getHex()).not.toBe(noon.getHex());
		expect(background.r + background.g + background.b).toBeLessThan(noon.r + noon.g + noon.b);
		dayNight.setUnderground(false);
		expect(background.equals(noon)).toBe(true);
	});

	it("pushes the haze further away as the camera moves back", () => {
		const { scene, sky: dayNight } = sky();
		dayNight.setCameraDistance(10);
		const near = scene.fog && "near" in scene.fog ? scene.fog.near : Number.NaN;
		dayNight.setCameraDistance(30);
		const far = scene.fog && "near" in scene.fog ? scene.fog.near : Number.NaN;
		expect(far).toBeGreaterThan(near);
	});
});

/**
 * 画面効果の並び。`EffectPass` は一覧を公開していないので、読み取りだけ行う。
 * 並びを見るのは、防いでいる不具合(コントラスト後の負の色)が実機の GPU でだけ起き、ソフトウェア描画の画素では確かめられないため。
 */
function effectsOf(post: PostProcessing): Effect[] {
	const pass = post.composer.passes.find((candidate) => candidate instanceof EffectPass);
	if (pass === undefined) return [];
	const list: unknown = Reflect.get(pass, "effects");
	return Array.isArray(list) ? list.filter((entry): entry is Effect => entry instanceof Effect) : [];
}

function stage(background: number) {
	renderer = new WebGLRenderer();
	renderer.setSize(64, 64);
	const scene = new Scene();
	scene.background = new Color(background);
	const camera = new PerspectiveCamera(40, 1, 0.1, 100);
	camera.position.set(0, 3, 12);
	const post = createPostProcessing(renderer, scene, camera);
	return { post, renderer };
}

describe("the screen effects", () => {
	it("does not complain that the depth-of-field shader has changed", () => {
		const warn = vi.spyOn(console, "warn");
		stage(0x202020);
		expect(warn).not.toHaveBeenCalled();
	});

	it("lifts colours that went below zero straight after the contrast effect", () => {
		const { post } = stage(0x202020);
		const names = effectsOf(post).map((effect) => effect.name);
		const contrast = names.indexOf("BrightnessContrastEffect");
		expect(contrast).toBeGreaterThanOrEqual(0);
		expect(names[contrast + 1]).toBe("BlackFloorEffect");
	});

	it("draws a dark picture through all of the effects without bad colours", () => {
		const { post, renderer: gl } = stage(0x101010);
		post.composer.setSize(64, 64);
		post.setNight(1);
		post.composer.render(0.016);
		const context = gl.getContext();
		const pixels = new Uint8Array(64 * 4);
		// まん中の行。一様な暗い絵なので、斑点があれば値がばらつく。
		context.readPixels(0, 32, 64, 1, context.RGBA, context.UNSIGNED_BYTE, pixels);
		const middle = Array.from(pixels.slice(24 * 4, 40 * 4));
		for (let pixel = 0; pixel < 16; pixel++) {
			expect(middle.slice(pixel * 4, pixel * 4 + 3)).toEqual(middle.slice(0, 3));
			expect(middle[pixel * 4 + 3]).toBe(255);
		}
	});

	it("grades the picture differently at night", () => {
		const { post, renderer: gl } = stage(0x808080);
		post.composer.setSize(64, 64);
		const context = gl.getContext();
		const centre = (night: number): number[] => {
			post.setNight(night);
			post.composer.render(0.016);
			const pixels = new Uint8Array(4);
			context.readPixels(32, 32, 1, 1, context.RGBA, context.UNSIGNED_BYTE, pixels);
			return Array.from(pixels);
		};
		const day = centre(0);
		// 同じ設定で描き直しても画素は揺れない。
		expect(centre(0)).toEqual(day);
		expect(centre(1)).not.toEqual(day);
		// 夜を見たあと昼に戻すと、最初の昼と同じ画素に戻る。
		expect(centre(0)).toEqual(day);
	});
});
