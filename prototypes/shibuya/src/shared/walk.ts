import type { GridSpec, Ground } from "./grid.ts";
import type { Point } from "./orbit.ts";

export const PLAYER_RADIUS = 0.42;

export interface WalkGrid {
	grid: GridSpec;
	ground: Ground;
	metersPerUnit: number;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

function mix(a: number, b: number, t: number): number {
	return a + (b - a) * t;
}

export function canStand({ grid, ground, metersPerUnit }: WalkGrid, { x, z }: Point, radius: number): boolean {
	const col = x * metersPerUnit - grid.minEast;
	const row = z * metersPerUnit + grid.maxNorth;
	const r = radius * metersPerUnit;
	if (col - r < 0 || row - r < 0 || col + r >= grid.width || row + r >= grid.height) return false;
	for (let j = Math.floor(row - r); j <= Math.floor(row + r); j++) {
		for (let i = Math.floor(col - r); i <= Math.floor(col + r); i++) {
			if (ground.blocked[j * grid.width + i] !== 1) continue;
			const dx = col - clamp(col, i, i + 1);
			const dz = row - clamp(row, j, j + 1);
			if (dx * dx + dz * dz <= r * r) return false;
		}
	}
	return true;
}

export function walk(map: WalkGrid, from: Point, delta: Point, radius: number): Point {
	// Split long movement so a frame cannot skip over a blocked cell.
	const steps = Math.max(1, Math.ceil(Math.hypot(delta.x, delta.z) * map.metersPerUnit * 4));
	const dx = delta.x / steps;
	const dz = delta.z / steps;
	let { x, z } = from;
	for (let i = 0; i < steps; i++) {
		if (canStand(map, { x: x + dx, z: z + dz }, radius)) {
			x += dx;
			z += dz;
		} else {
			if (canStand(map, { x: x + dx, z }, radius)) x += dx;
			if (canStand(map, { x, z: z + dz }, radius)) z += dz;
		}
	}
	return { x, z };
}

export function groundHeight({ grid, ground, metersPerUnit }: WalkGrid, { x, z }: Point): number {
	// The samples lie at cell centers, half a meter in from the grid bounds.
	const col = clamp(x * metersPerUnit - grid.minEast - 0.5, 0, grid.width - 1);
	const row = clamp(z * metersPerUnit + grid.maxNorth - 0.5, 0, grid.height - 1);
	const i = Math.floor(col);
	const j = Math.floor(row);
	const next = Math.min(i + 1, grid.width - 1);
	const bottom = Math.min(j + 1, grid.height - 1);
	const height = (column: number, line: number) => ground.heights[line * grid.width + column] ?? 0;
	const north = mix(height(i, j), height(next, j), col - i);
	const south = mix(height(i, bottom), height(next, bottom), col - i);
	return mix(north, south, row - j) / metersPerUnit;
}

/** Keep valid starts as-is, otherwise find the nearest standable cell center. */
export function nearestWalkable(map: WalkGrid, from: Point, radius: number): Point | undefined {
	if (canStand(map, from, radius)) return from;
	const { grid, metersPerUnit } = map;
	let closest: Point | undefined;
	let distance = Infinity;
	for (let row = 0; row < grid.height; row++) {
		for (let col = 0; col < grid.width; col++) {
			const x = (grid.minEast + col + 0.5) / metersPerUnit;
			const z = (row - grid.maxNorth + 0.5) / metersPerUnit;
			const candidate = Math.hypot(x - from.x, z - from.z);
			if (candidate < distance && canStand(map, { x, z }, radius)) {
				closest = { x, z };
				distance = candidate;
			}
		}
	}
	return closest;
}
