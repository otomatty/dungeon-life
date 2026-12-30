// The shape of a house: what it covers, where its door is and how high it stands.
// This module has no rendering dependencies, so it can be unit-tested. houses.ts builds the models.

import type { TilePos } from "./map.ts";

export interface HouseDef {
	/**
	 * Centre of the footprint, counted in tiles from the north-west corner of the map: 20.5 is the
	 * middle of tile 20, 21 the line between tiles 20 and 21.
	 */
	x: number;
	z: number;
	/** Size of the footprint in tiles, seen from the front. */
	width: number;
	depth: number;
	/**
	 * Which way the front looks, in degrees: 0 is south (towards the camera), more turns it to the
	 * east, less to the west. Only houses that have always stood here are turned; those the player
	 * builds follow the tiles.
	 */
	turn: number;
	storeys: 1 | 2;
	roof: "slate" | "terracotta";
	/** Direction of the roof ridge before turning: "x" shows a tiled slope at the front, "z" a gable. */
	ridge: "x" | "z";
	/** Which tile of the front wall holds the door, counted from its left. */
	door: number;
	/** Nobody has lived here for years: the roof has faded and no light burns at night. */
	vacant?: boolean;
}

export const STOREY_HEIGHT = 1.5;
/** How far the upper floor sticks out over the ground floor on every side. */
export const JETTY = 0.1;
export const ROOF_PITCH = (42 * Math.PI) / 180;
/** How far the roof reaches past the walls: down the slope, and beyond the gable ends. */
export const EAVES = 0.3;
export const VERGE = 0.25;

/** A tile is taken when a house covers more than this share of it. */
const COVERED_SHARE = 0.12;
/** How finely a tile is looked at to work out that share: this many points along each side. */
const SAMPLES = 8;
/** Distance from the front wall at which someone stands to knock on the door. */
const DOORSTEP = 0.6;

/** A point of the map as the house sees it: across its front (to its left is negative) and out of it. */
function fromHouse(house: HouseDef, x: number, z: number): { across: number; out: number } {
	const turn = (house.turn * Math.PI) / 180;
	const dx = x - house.x;
	const dz = z - house.z;
	return {
		across: dx * Math.cos(turn) - dz * Math.sin(turn),
		out: dx * Math.sin(turn) + dz * Math.cos(turn),
	};
}

/** True when a point of the map lies inside the walls. */
export function isInside(house: HouseDef, x: number, z: number): boolean {
	const { across, out } = fromHouse(house, x, z);
	return Math.abs(across) < house.width / 2 && Math.abs(out) < house.depth / 2;
}

/**
 * The tiles nobody can walk on because of the house. A turned house still takes whole tiles, those
 * it covers a good part of; the slivers it only touches stay open.
 */
export function coveredTiles(house: HouseDef): TilePos[] {
	const reach = Math.hypot(house.width, house.depth) / 2;
	const tiles: TilePos[] = [];
	for (let tz = Math.floor(house.z - reach); tz <= house.z + reach; tz++) {
		for (let tx = Math.floor(house.x - reach); tx <= house.x + reach; tx++) {
			let inside = 0;
			for (let sample = 0; sample < SAMPLES * SAMPLES; sample++) {
				const x = tx + ((sample % SAMPLES) + 0.5) / SAMPLES;
				const z = tz + (Math.floor(sample / SAMPLES) + 0.5) / SAMPLES;
				if (isInside(house, x, z)) inside++;
			}
			if (inside > SAMPLES * SAMPLES * COVERED_SHARE) tiles.push({ tx, tz });
		}
	}
	return tiles;
}

/** Where someone stands to knock on the door, in the same coordinates as the centre of the house. */
export function doorstepOf(house: HouseDef): { x: number; z: number } {
	const turn = (house.turn * Math.PI) / 180;
	const across = house.door + 0.5 - house.width / 2;
	const out = house.depth / 2 + DOORSTEP;
	return {
		x: house.x + across * Math.cos(turn) + out * Math.sin(turn),
		z: house.z - across * Math.sin(turn) + out * Math.cos(turn),
	};
}

/** How high the house reaches above a point of the ground, roof included: 0 where nothing is overhead. */
export function houseTopAt(house: HouseDef, x: number, z: number): number {
	const { across, out } = fromHouse(house, x, z);
	const jetty = house.storeys === 2 ? JETTY : 0;
	const alongRidge = Math.abs(house.ridge === "x" ? across : out);
	const fromRidge = Math.abs(house.ridge === "x" ? out : across);
	const halfLength = (house.ridge === "x" ? house.width : house.depth) / 2 + jetty;
	const halfSpan = (house.ridge === "x" ? house.depth : house.width) / 2 + jetty;
	if (alongRidge > halfLength + VERGE || fromRidge > halfSpan + EAVES) return 0;
	return house.storeys * STOREY_HEIGHT + (halfSpan - fromRidge) * Math.tan(ROOF_PITCH);
}
