// The wasteland east of the river, which the hero clears one tile at a time (#32).
// This module has no rendering dependencies, so it can be unit-tested.
//
//   wild ground, overgrown --cut--> cleared, a rock or stump still stands --remove--> open
//   wild ground, only weeds --cut--> open

import { LAND_SIGNS, MATERIALS, type Facing, type Material, type Materials } from "../../shared/save.ts";
import {
	blockedTiles,
	heightAt,
	MAP_DEPTH,
	MAP_WIDTH,
	reachableTiles,
	STEP_HEIGHT,
	TILES,
	type Deco,
	type Tile,
	type TilePos,
} from "./map.ts";

/** What the hero can do to a tile: cut what grows there, or take away what the cutting laid bare. */
export type Job = "cut" | "remove";

export interface JobSpot extends TilePos {
	job: Job;
}

/** What removing these yields. Everything else that grows in the wasteland is simply cut. */
const YIELDS: Partial<Record<Deco, Material>> = { rock: "stone", stump: "wood", deadTree: "wood" };

/** How far in front of them the hero works, in tiles. Standing right before a tile, they reach well into it. */
const REACH = 0.7;
const AHEAD: Record<Facing, readonly [number, number]> = {
	down: [0, 1],
	up: [0, -1],
	left: [-1, 0],
	right: [1, 0],
};

/** The valley as the hero has changed it, and what they gathered while doing so. */
export class Farm {
	/** The same tiles as TILES, except where the hero has worked. */
	readonly tiles: readonly (readonly Tile[])[];
	/** For every tile, whether something keeps people from walking there. */
	readonly blocked: readonly (readonly boolean[])[];
	readonly materials: Record<Material, number> = { grass: 0, stone: 0, wood: 0 };

	private readonly land: Tile[][];
	private readonly closed: boolean[][];

	constructor() {
		this.land = TILES.map((row) => row.map((tile) => ({ ...tile })));
		this.closed = blockedTiles(this.land);
		this.tiles = this.land;
		this.blocked = this.closed;
	}

	/** What there is to do on a tile, or null. */
	jobAt(tx: number, tz: number): Job | null {
		const tile = this.land[tz]?.[tx];
		// Bare wild ground lies only under the empty house.
		if (tile === undefined || tile.deco === null) return null;
		if (tile.ground === "wild") return "cut";
		return tile.ground === "cleared" ? "remove" : null;
	}

	/** The work right in front of someone who stands at a point of the world, or null. */
	jobAhead(x: number, z: number, facing: Facing): JobSpot | null {
		const [dx, dz] = AHEAD[facing];
		const tx = Math.floor(x + dx * REACH + MAP_WIDTH / 2);
		const tz = Math.floor(z + dz * REACH + MAP_DEPTH / 2);
		const job = this.jobAt(tx, tz);
		const height = this.land[tz]?.[tx]?.height;
		if (job === null || height === undefined) return null;
		// Not up a wall, nor down over the edge of a terrace.
		return Math.abs(heightAt(x, z) - height) > STEP_HEIGHT ? null : { tx, tz, job };
	}

	/** Does the next piece of work on a tile and keeps what it yields. Null when there is nothing to do. */
	work(tx: number, tz: number): Material | null {
		const tile = this.land[tz]?.[tx];
		const job = this.jobAt(tx, tz);
		if (tile === undefined || job === null) return null;
		const material = job === "remove" && tile.deco !== null ? YIELDS[tile.deco] : "grass";
		if (material === undefined) return null;
		this.change(tx, tz, job);
		this.materials[material] += 1;
		return material;
	}

	/** True when the hero can walk from their house to a point of the world, over what has been opened so far. */
	isReachableAt(x: number, z: number): boolean {
		const reached = reachableTiles(this.land, this.closed);
		return reached[Math.floor(z + MAP_DEPTH / 2)]?.[Math.floor(x + MAP_WIDTH / 2)] ?? false;
	}

	/** The cleared land as a drawing for the save: one character a tile, with nothing after the last sign of a row. */
	draw(): string[] {
		const rows = this.land.map((row) =>
			row
				.map(({ ground, deco }) => {
					if (ground !== "cleared") return LAND_SIGNS.untouched;
					return deco === null ? LAND_SIGNS.open : LAND_SIGNS.cut;
				})
				.join("")
				.replace(/\.+$/u, ""),
		);
		while (rows.at(-1) === "") rows.pop();
		return rows;
	}

	/** Takes over what a save says. Signs on tiles that are no wasteland (any more) are passed over. */
	restore(land: readonly string[], materials: Materials) {
		land.forEach((row, tz) => {
			Array.from(row).forEach((sign, tx) => {
				if (sign === LAND_SIGNS.untouched) return;
				if (this.jobAt(tx, tz) === "cut") this.change(tx, tz, "cut");
				if (sign === LAND_SIGNS.open && this.jobAt(tx, tz) === "remove") this.change(tx, tz, "remove");
			});
		});
		for (const material of MATERIALS) this.materials[material] = materials[material];
	}

	/** Cutting leaves only rocks, stumps and dead trees; once those are gone too, the tile can be walked on. */
	private change(tx: number, tz: number, job: Job) {
		const tile = this.land[tz]?.[tx];
		const closed = this.closed[tz];
		if (tile === undefined || closed === undefined) return;
		tile.ground = "cleared";
		if (job === "remove" || (tile.deco !== null && YIELDS[tile.deco] === undefined)) tile.deco = null;
		closed[tx] = tile.deco !== null;
	}
}
