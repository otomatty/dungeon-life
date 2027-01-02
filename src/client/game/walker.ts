// Someone who walks somewhere on purpose, along a route of tiles (see route.ts).
// This module has no rendering dependencies, so it can be unit-tested.

import type { Facing, Spot } from "../../shared/save.ts";
import { canStandAt, heightAt, STEP_HEIGHT, tileAt, tileCenter, type Blocked, type TilePos } from "./map.ts";
import { facingTowards } from "./wander.ts";

const BODY_RADIUS = 0.28;
/** How many tiles of the route they look ahead for a short cut. */
const LOOK_AHEAD = 8;
/** How finely a straight line is checked for things in the way, in world units. */
const PACE = 0.1;

export class Walker {
	x: number;
	z: number;
	facing: Facing;
	/** True while they walked during the last update. */
	moving = false;

	private route: readonly TilePos[] = [];
	/** Which tile of the route they are walking to. */
	private next = 0;

	constructor(
		spot: Spot,
		private readonly blocked: Blocked,
	) {
		this.x = spot.x;
		this.z = spot.z;
		this.facing = spot.facing;
	}

	get tile(): TilePos {
		return tileAt(this.x, this.z);
	}

	/** Where they are headed for, or the tile they stand on. */
	get end(): TilePos {
		return this.route.at(-1) ?? this.tile;
	}

	/** Sets out along a route that begins next to the tile they stand on. */
	setOut(route: readonly TilePos[]) {
		this.route = route;
		this.aimAt(0);
	}

	/** Walks on for a while. True once they are where the route ends. */
	walk(deltaSec: number, speed: number): boolean {
		let left = speed * deltaSec;
		this.moving = false;
		for (let goal = this.goal(); goal !== null; goal = this.goal()) {
			const dx = goal.x - this.x;
			const dz = goal.z - this.z;
			const distance = Math.hypot(dx, dz);
			this.moving = true;
			if (distance > left) {
				this.x += (dx / distance) * left;
				this.z += (dz / distance) * left;
				return false;
			}
			left -= distance;
			this.x = goal.x;
			this.z = goal.z;
			this.aimAt(this.next + 1);
		}
		return true;
	}

	/** Stays where they are and forgets where they were going. */
	stand() {
		this.route = [];
		this.moving = false;
	}

	face(x: number, z: number) {
		this.facing = facingTowards(x - this.x, z - this.z);
	}

	private goal(): { x: number; z: number } | null {
		const tile = this.route[this.next];
		return tile === undefined ? null : tileCenter(tile.tx, tile.tz);
	}

	/** Picks where to walk next: as far along the route as the way is clear, and at least the tile with this number. */
	private aimAt(nearest: number) {
		this.next = nearest;
		for (let ahead = Math.min(nearest + LOOK_AHEAD, this.route.length - 1); ahead > nearest; ahead--) {
			const tile = this.route[ahead];
			if (tile === undefined || !this.isClearTo(tileCenter(tile.tx, tile.tz))) continue;
			this.next = ahead;
			break;
		}
		const goal = this.goal();
		if (goal !== null) this.face(goal.x, goal.z);
	}

	/** True when they can walk to a point in a straight line: nothing stands in the way, and no terrace ends there. */
	private isClearTo(goal: { x: number; z: number }): boolean {
		const dx = goal.x - this.x;
		const dz = goal.z - this.z;
		const paces = Math.ceil(Math.hypot(dx, dz) / PACE);
		let height = heightAt(this.x, this.z);
		for (let pace = 1; pace <= paces; pace++) {
			const x = this.x + (dx * pace) / paces;
			const z = this.z + (dz * pace) / paces;
			const here = heightAt(x, z);
			if (!canStandAt(x, z, BODY_RADIUS, this.blocked) || Math.abs(here - height) > STEP_HEIGHT) return false;
			height = here;
		}
		return true;
	}
}
