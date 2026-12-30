import { houseTopAt, isInside } from "../src/client/game/house.ts";
import { heightAt, HOUSES, MAP_DEPTH, MAP_WIDTH, TILES, WATER_DEPTH, type Tile } from "../src/client/game/map.ts";

// 「道と戸口で、立った人の体が半分以上隠れない」を確かめる道具。
// 位置はマス単位(20.5 = マス 20 の中央)。カメラは南から 22 度で見下ろすので、体の各点から
// 南へ、その角度で上っていく線をたどり、土地・家・背の高い木に当たるかを調べる。

const SLOPE = Math.tan((22 * Math.PI) / 180);
/** 体を調べる点。横に 3 列、足元から頭まで 7 段。 */
const ACROSS = [-0.22, 0, 0.22];
const UP = [0.12, 0.3, 0.48, 0.66, 0.84, 1.02, 1.2];
/** どこまで南を調べるか。いちばん高い物(2 階建ての家)でも、これより遠くからは隠さない。 */
const REACH = 14;
/** 屋根は薄い板なので、その下はくぐって見える。 */
const ROOF_THICKNESS = 0.35;

/** 背の高い草木の絵の幅の半分と高さ(いちばん大きく描かれたとき)。 */
const TALL_PLANTS: Partial<Record<NonNullable<Tile["deco"]>, { half: number; height: number }>> = {
	tree: { half: 1.15, height: 3.45 },
	pine: { half: 1.15, height: 4.03 },
	deadTree: { half: 0.75, height: 2.32 },
};

export interface BodyPoint {
	x: number;
	y: number;
	z: number;
	hidden: boolean;
}

/** その地点の、見た目の地面の高さ(川は水面)。 */
function landTop(x: number, z: number): number {
	const wet = TILES[Math.floor(z)]?.[Math.floor(x)]?.ground === "water";
	return heightAt(x - MAP_WIDTH / 2, z - MAP_DEPTH / 2) - (wet ? WATER_DEPTH : 0);
}

const roofs = HOUSES.map((house) => ({
	house,
	base: TILES[Math.floor(house.z)]?.[Math.floor(house.x)]?.height ?? 0,
	reach: Math.hypot(house.width, house.depth) / 2 + 0.5,
}));

function hiddenByLandOrHouse(x: number, y: number, z: number): boolean {
	const near = roofs.filter(({ house, reach }) => Math.abs(house.x - x) < reach);
	for (let away = 0.15; away < REACH; away += 0.1) {
		const south = z + away;
		const height = y + away * SLOPE;
		if (landTop(x, south) > height + 0.02) return true;
		for (const { house, base } of near) {
			const top = houseTopAt(house, x, south);
			if (top === 0 || height >= base + top) continue;
			if (isInside(house, x, south) || height > base + top - ROOF_THICKNESS) return true;
		}
	}
	return false;
}

/** そこに立つ人の体の点。土地と家に隠れるかは、草木の生え方で変わらないので先に調べておく。 */
export function bodyAt(x: number, z: number): BodyPoint[] {
	const foot = landTop(x, z);
	return ACROSS.flatMap((across) =>
		UP.map((up) => ({
			x: x + across,
			y: foot + up,
			z,
			hidden: hiddenByLandOrHouse(x + across, foot + up, z),
		})),
	);
}

export interface TallPlant {
	x: number;
	z: number;
	foot: number;
	half: number;
	height: number;
}

export function tallPlants(tiles: readonly (readonly Tile[])[]): TallPlant[] {
	return tiles.flatMap((row, tz) =>
		row.flatMap((tile, tx) => {
			const size = tile.deco === null ? undefined : TALL_PLANTS[tile.deco];
			return size === undefined ? [] : [{ x: tx + 0.5, z: tz + 0.5, foot: tile.height, ...size }];
		}),
	);
}

/** 体のうち、見えない点の割合。 */
export function hiddenShare(body: readonly BodyPoint[], plants: readonly TallPlant[] = []): number {
	const isHidden = (point: BodyPoint) =>
		point.hidden ||
		plants.some((plant) => {
			const away = plant.z - point.z;
			return away > 0 && Math.abs(plant.x - point.x) < plant.half && point.y + away * SLOPE < plant.foot + plant.height;
		});
	return body.filter((point) => isHidden(point)).length / body.length;
}
