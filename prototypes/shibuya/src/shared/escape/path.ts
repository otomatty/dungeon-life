import { gridIndex } from "../grid.ts";
import type { Point } from "../orbit.ts";
import { canStand, PLAYER_RADIUS, type WalkGrid } from "../walk.ts";
import { distanceBetween, type Fear, inSafety, SAFETY_RADIUS } from "./rules.ts";

const DIRECTIONS = [0, 1, 2, 3];
const REBUILD_SECONDS = 0.5;
const WATCHED_SPEED_FACTOR = 0.15;
export const CATCH_RADIUS = 0.9;

export function isPursuerWatched(inView: boolean, reading: boolean): boolean {
	return inView && !reading;
}

function distanceToSegment(point: Point, a: Point, b: Point): number {
	const x = b.x - a.x;
	const z = b.z - a.z;
	const ratio = Math.min(1, Math.max(0, ((point.x - a.x) * x + (point.z - a.z) * z) / (x * x + z * z || 1)));
	return Math.hypot(point.x - a.x - x * ratio, point.z - a.z - z * ratio);
}

export class EscapePath {
	private readonly centers: Point[];
	private readonly edges: Uint8Array;
	private readonly safeCells: Uint8Array;
	private readonly exposedEdges: Uint8Array;
	private readonly queue: Int32Array;
	private readonly standable: Uint8Array;

	constructor(
		private readonly map: WalkGrid,
		private readonly lamps: readonly Point[],
	) {
		const { grid, metersPerUnit } = map;
		const size = grid.width * grid.height;
		this.edges = new Uint8Array(size);
		this.safeCells = new Uint8Array(size);
		this.exposedEdges = new Uint8Array(size);
		this.queue = new Int32Array(size);
		this.standable = new Uint8Array(size);
		this.centers = Array.from({ length: size }, (_, index) => ({
			x: (grid.minEast + (index % grid.width) + 0.5) / metersPerUnit,
			z: (Math.floor(index / grid.width) - grid.maxNorth + 0.5) / metersPerUnit,
		}));
		for (const [index, point] of this.centers.entries()) {
			if (canStand(map, point, PLAYER_RADIUS)) this.standable[index] = 1;
			if (lamps.some((lamp) => distanceBetween(lamp, point) <= SAFETY_RADIUS)) this.safeCells[index] = 1;
		}
		for (const [index, a] of this.centers.entries()) {
			if (!this.standable[index]) continue;
			let edges = 0;
			let exposed = 0;
			for (const dir of DIRECTIONS) {
				const neighbor = this.neighbor(index, dir);
				const b = this.centers[neighbor];
				if (b === undefined || !this.standable[neighbor]) continue;
				if (!canStand(map, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, PLAYER_RADIUS)) continue;
				edges |= 1 << dir;
				if (!lamps.some((lamp) => distanceToSegment(lamp, a, b) <= SAFETY_RADIUS)) exposed |= 1 << dir;
			}
			this.edges[index] = edges;
			this.exposedEdges[index] = exposed;
		}
	}

	private neighbor(index: number, dir: number): number {
		const width = this.map.grid.width;
		if (dir === 0) return index % width > 0 ? index - 1 : -1;
		if (dir === 1) return index % width < width - 1 ? index + 1 : -1;
		return dir === 2 ? index - width : index + width;
	}

	point(index: number): Point | undefined {
		return this.centers[index];
	}

	cell(point: Point): number {
		const { grid, metersPerUnit } = this.map;
		const index = gridIndex(grid, point.x * metersPerUnit, -point.z * metersPerUnit);
		if (this.standable[index]) return index;
		let closest = -1;
		let best = Infinity;
		for (const [candidate, center] of this.centers.entries()) {
			if (!this.standable[candidate]) continue;
			const distance = distanceBetween(center, point);
			if (distance < best) {
				best = distance;
				closest = candidate;
			}
		}
		return closest;
	}

	field(player: Point, respectSafety = true): Int32Array {
		const field = new Int32Array(this.centers.length).fill(-1);
		const origin = this.cell(player);
		if (origin < 0) return field;
		const safeOrigin = respectSafety && inSafety(player, this.lamps);
		this.queue[0] = origin;
		field[origin] = 0;
		let tail = 1;
		for (let head = 0; head < tail; head++) {
			const current = this.queue[head] ?? -1;
			const cost = (field[current] ?? -1) + 1;
			// The reverse search can leave the player's light, but must never enter another light.
			// The exact player position and its cell center may straddle the boundary.
			const fromInside =
				(current === origin && this.safeCells[origin] === 1) || (safeOrigin && this.safeCells[current] === 1);
			const edges = (respectSafety && !fromInside ? this.exposedEdges[current] : this.edges[current]) ?? 0;
			for (const dir of DIRECTIONS) {
				if (!(edges & (1 << dir))) continue;
				const next = this.neighbor(current, dir);
				if (field[next] !== -1) continue;
				field[next] = cost;
				this.queue[tail++] = next;
			}
		}
		return field;
	}

	spawn(player: Point, field: Int32Array, watched: (point: Point) => boolean): number {
		let farthest = -1;
		let best = 25;
		for (const [index, point] of this.centers.entries()) {
			if ((field[index] ?? -1) < 0 || this.safeCells[index]) continue;
			const distance = distanceBetween(point, player);
			if (distance < best || (distance === best && farthest >= 0) || watched(point)) continue;
			farthest = index;
			best = distance;
		}
		return farthest;
	}

	next(from: number, field: Int32Array): number {
		let best = field[from] ?? -1;
		let next = from;
		const edges = this.exposedEdges[from] ?? 0;
		for (const dir of DIRECTIONS) {
			if (!(edges & (1 << dir))) continue;
			const neighbor = this.neighbor(from, dir);
			const cost = field[neighbor] ?? -1;
			if (cost >= 0 && (best < 0 || cost < best)) {
				next = neighbor;
				best = cost;
			}
		}
		return next;
	}
}

export class Pursuer {
	position: Point | undefined;
	private current = -1;
	private target = -1;
	private field: Int32Array | undefined;
	private sinceField = REBUILD_SECONDS;

	constructor(private readonly path: EscapePath) {}

	reset(): void {
		this.position = undefined;
		this.current = -1;
		this.target = -1;
		this.sinceField = REBUILD_SECONDS;
	}

	update(
		seconds: number,
		minutes: number,
		fear: Fear,
		player: Point,
		watched: (point: Point) => boolean,
		elapsed = seconds,
	): void {
		this.sinceField += elapsed;
		if (this.sinceField >= REBUILD_SECONDS || !this.field) {
			this.field = this.path.field(player);
			this.sinceField %= REBUILD_SECONDS;
			if (!this.position) {
				this.current = this.path.spawn(player, this.field, watched);
				this.target = this.current;
				this.position = this.path.point(this.current);
			}
		}
		let position = this.position;
		if (!position) return;
		const speed = (2.2 + 0.2 * Math.floor(minutes / 60)) * (fear === "low" ? 0.8 : 1);
		let remaining = seconds * speed * (watched(position) ? WATCHED_SPEED_FACTOR : 1);
		while (remaining > 0) {
			if (this.current === this.target) this.target = this.path.next(this.current, this.field);
			if (this.current === this.target) break;
			const destination = this.path.point(this.target);
			if (!destination) break;
			const distance = distanceBetween(position, destination);
			if (remaining < distance) {
				const ratio = remaining / distance;
				position = {
					x: position.x + (destination.x - position.x) * ratio,
					z: position.z + (destination.z - position.z) * ratio,
				};
				break;
			}
			position = destination;
			this.current = this.target;
			remaining -= distance;
		}
		this.position = position;
	}
}
