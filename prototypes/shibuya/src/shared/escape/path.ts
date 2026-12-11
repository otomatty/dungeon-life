import { gridIndex } from "../grid.ts";
import type { Point } from "../orbit.ts";
import { canStand, PLAYER_RADIUS, type WalkGrid } from "../walk.ts";
import { distanceBetween, type Fear, inSafety, SAFETY_RADIUS } from "./rules.ts";

const DIRECTIONS = [0, 1, 2, 3];
const REBUILD_SECONDS = 0.5;
const SEARCH_RADIUS = 64;
const SPAWN_MIN = 25;
const SPAWN_MAX = 45;
const CACHED = 16;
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
	private readonly distances: Int32Array;
	private visited = 0;
	private readonly edges: Uint8Array;
	private readonly safeCells: Uint8Array;
	private readonly exposedEdges: Uint8Array;
	private readonly queue: Int32Array;
	private readonly standable: Int8Array;

	constructor(
		private readonly map: WalkGrid,
		private readonly lamps: readonly Point[],
	) {
		const size = map.grid.width * map.grid.height;
		this.edges = new Uint8Array(size);
		this.safeCells = new Uint8Array(size);
		this.exposedEdges = new Uint8Array(size);
		this.queue = new Int32Array(size);
		this.standable = new Int8Array(size);
		this.distances = new Int32Array(size).fill(-1);
	}

	private canUse(index: number, point: Point): boolean {
		if (this.standable[index] === 0) this.standable[index] = canStand(this.map, point, PLAYER_RADIUS) ? 1 : -1;
		return this.standable[index] === 1;
	}

	private cacheEdges(index: number, a: Point): void {
		let edges = CACHED;
		let exposed = 0;
		for (const dir of DIRECTIONS) {
			const neighbor = this.neighbor(index, dir);
			const b = this.point(neighbor);
			if (b === undefined || !this.canUse(neighbor, b)) continue;
			if (!canStand(this.map, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, PLAYER_RADIUS)) continue;
			edges |= 1 << dir;
			if (!this.lamps.some((lamp) => distanceToSegment(lamp, a, b) <= SAFETY_RADIUS)) exposed |= 1 << dir;
		}
		this.edges[index] = edges;
		this.exposedEdges[index] = exposed;
		this.safeCells[index] = inSafety(a, this.lamps) ? 1 : 0;
	}

	private neighbor(index: number, dir: number): number {
		const width = this.map.grid.width;
		if (dir === 0) return index % width > 0 ? index - 1 : -1;
		if (dir === 1) return index % width < width - 1 ? index + 1 : -1;
		return dir === 2 ? index - width : index + width;
	}

	point(index: number): Point | undefined {
		if (index < 0 || index >= this.distances.length) return undefined;
		const { grid, metersPerUnit } = this.map;
		return {
			x: (grid.minEast + (index % grid.width) + 0.5) / metersPerUnit,
			z: (Math.floor(index / grid.width) - grid.maxNorth + 0.5) / metersPerUnit,
		};
	}

	cell(point: Point): number {
		const { grid, metersPerUnit } = this.map;
		const index = gridIndex(grid, point.x * metersPerUnit, -point.z * metersPerUnit);
		const center = this.point(index);
		if (center && this.canUse(index, center)) return index;
		const col = point.x * metersPerUnit - grid.minEast - 0.5;
		const row = point.z * metersPerUnit + grid.maxNorth - 0.5;
		const range = SEARCH_RADIUS * metersPerUnit;
		let closest = -1;
		let best = SEARCH_RADIUS;
		for (let y = Math.max(0, Math.ceil(row - range)); y <= Math.min(grid.height - 1, row + range); y++) {
			for (let x = Math.max(0, Math.ceil(col - range)); x <= Math.min(grid.width - 1, col + range); x++) {
				const distance = Math.hypot(x - col, y - row) / metersPerUnit;
				if (distance >= best) continue;
				const candidate = y * grid.width + x;
				const at = this.point(candidate);
				if (at && this.canUse(candidate, at)) {
					closest = candidate;
					best = distance;
				}
			}
		}
		return closest;
	}

	// The returned distances are valid until the next rebuild.
	field(player: Point, respectSafety = true): Int32Array {
		const field = this.distances;
		for (let i = 0; i < this.visited; i++) field[this.queue[i] ?? -1] = -1;
		this.visited = 0;
		const origin = this.cell(player);
		if (origin < 0) return field;
		const safeOrigin = respectSafety && inSafety(player, this.lamps);
		this.queue[0] = origin;
		field[origin] = 0;
		const { grid, metersPerUnit } = this.map;
		const playerCol = player.x * metersPerUnit - grid.minEast - 0.5;
		const playerRow = player.z * metersPerUnit + grid.maxNorth - 0.5;
		const radiusSquared = (SEARCH_RADIUS * metersPerUnit) ** 2;
		let tail = 1;
		for (let head = 0; head < tail; head++) {
			const current = this.queue[head] ?? -1;
			if (!((this.edges[current] ?? 0) & CACHED)) {
				const center = this.point(current);
				if (center) this.cacheEdges(current, center);
			}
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
				const dx = (next % grid.width) - playerCol;
				const dz = Math.floor(next / grid.width) - playerRow;
				if (dx * dx + dz * dz > radiusSquared) continue;
				field[next] = cost;
				this.queue[tail++] = next;
			}
		}
		this.visited = tail;
		return field;
	}

	spawn(player: Point, watched: (point: Point) => boolean): number {
		let farthest = -1;
		let best = -Infinity;
		let fallback = -1;
		let nearest = Infinity;
		for (let i = 0; i < this.visited; i++) {
			const index = this.queue[i] ?? -1;
			const point = this.point(index);
			if (!point || this.safeCells[index]) continue;
			const distance = distanceBetween(point, player);
			if (distance < SPAWN_MIN) continue;
			if (distance <= SPAWN_MAX) {
				if (distance > best && !watched(point)) {
					farthest = index;
					best = distance;
				}
			} else if (farthest < 0 && distance < nearest && !watched(point)) {
				fallback = index;
				nearest = distance;
			}
		}
		return farthest >= 0 ? farthest : fallback;
	}

	next(from: number, field: Int32Array): number {
		let best = field[from] ?? -1;
		if (best < 0) return from;
		let next = from;
		const edges = this.exposedEdges[from] ?? 0;
		for (const dir of DIRECTIONS) {
			if (!(edges & (1 << dir))) continue;
			const neighbor = this.neighbor(from, dir);
			const cost = field[neighbor] ?? -1;
			if (cost >= 0 && cost < best) {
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
				this.current = this.path.spawn(player, watched);
				this.target = this.current;
				this.position = this.path.point(this.current);
			}
		}
		let position = this.position;
		if (!position || distanceBetween(position, player) > SEARCH_RADIUS || (this.field[this.current] ?? -1) < 0) return;
		const speed = (2.2 + 0.2 * Math.floor(minutes / 60)) * (fear === "low" ? 0.8 : 1);
		let remaining = seconds * speed * (watched(position) ? WATCHED_SPEED_FACTOR : 1);
		while (remaining > 0) {
			const center = this.path.point(this.current);
			if (!center) break;
			if ((this.field[this.target] ?? -1) < 0) this.target = this.current;
			if (this.current === this.target && position.x === center.x && position.z === center.z) {
				this.target = this.path.next(this.current, this.field);
				if (this.target === this.current) break;
			}
			const destination = this.path.point(this.target);
			if (!destination || distanceBetween(destination, player) > SEARCH_RADIUS) break;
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
