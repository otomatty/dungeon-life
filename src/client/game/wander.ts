import type { Facing } from "../../shared/save.ts";
import { canStandAt, moveWithCollision, tileAt, type Blocked, type TilePos } from "./map.ts";
import type { Random } from "./random.ts";

// Townspeople who stroll about near the spot where they belong.
// This module has no rendering dependencies, so it can be unit-tested.

const SPEED = 1.25;
const BODY_RADIUS = 0.28;
/** With someone this close they stop and turn to face them. */
const NOTICE_DISTANCE = 1.5;
const ARRIVED = 0.08;

/** The direction a step of (dx, dz) faces: along whichever axis it is longer. */
export function facingTowards(dx: number, dz: number): Facing {
	if (Math.abs(dx) > Math.abs(dz)) return dx > 0 ? "right" : "left";
	return dz > 0 ? "down" : "up";
}

/** Someone who walks to a random spot near home, stands a while, and walks again. */
export class Wanderer {
	/** The hero has to walk around them. */
	readonly letsPass = false;
	x: number;
	z: number;
	facing: Facing = "down";
	moving = false;

	private target: { x: number; z: number } | null = null;
	private rest: number;

	/** `radius`: how far from home they stray, in tiles. `blocked`: the tiles nobody can enter right now. */
	constructor(
		private readonly home: { x: number; z: number },
		private readonly radius: number,
		private readonly random: Random,
		private readonly blocked: Blocked,
	) {
		this.x = home.x;
		this.z = home.z;
		this.rest = 0.5 + random() * 3;
	}

	get homeTile(): TilePos {
		return tileAt(this.home.x, this.home.z);
	}

	/** `other`: where the hero is. Close to them the wanderer stands still and looks at them. */
	update(deltaSec: number, other: { x: number; z: number } | null) {
		if (other !== null && Math.hypot(other.x - this.x, other.z - this.z) < NOTICE_DISTANCE) {
			this.facing = facingTowards(other.x - this.x, other.z - this.z);
			this.moving = false;
			this.target = null;
			return;
		}
		if (this.target === null) {
			this.moving = false;
			this.rest -= deltaSec;
			if (this.rest <= 0) this.target = this.pickTarget();
			return;
		}
		const dx = this.target.x - this.x;
		const dz = this.target.z - this.z;
		const distance = Math.hypot(dx, dz);
		const reach = Math.min(distance, SPEED * deltaSec);
		const [stepX, stepZ] = [(dx / distance) * reach, (dz / distance) * reach];
		const next = moveWithCollision(this.x, this.z, stepX, stepZ, BODY_RADIUS, this.blocked);
		const moved = Math.hypot(next.x - this.x, next.z - this.z);
		this.facing = facingTowards(dx, dz);
		this.x = next.x;
		this.z = next.z;
		this.moving = moved > 0;
		// There, or stopped by a wall, a tree or the edge of a terrace: stand for a while.
		if (distance - moved < ARRIVED || moved < reach * 0.5) {
			this.target = null;
			this.rest = 1.5 + this.random() * 3.5;
		}
	}

	/** A spot near home that can be stood on, or none this time. */
	private pickTarget(): { x: number; z: number } | null {
		for (let attempt = 0; attempt < 6; attempt++) {
			const x = this.home.x + (this.random() * 2 - 1) * this.radius;
			const z = this.home.z + (this.random() * 2 - 1) * this.radius;
			if (canStandAt(x, z, BODY_RADIUS, this.blocked)) return { x, z };
		}
		this.rest = 1;
		return null;
	}
}
