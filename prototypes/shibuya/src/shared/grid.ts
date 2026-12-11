import type { Triangle } from "./geo.ts";

export interface GridSpec {
	minEast: number;
	maxNorth: number;
	width: number;
	height: number;
}

export interface RoadTriangle {
	positions: Triangle;
	kind: number;
}

export interface Ground {
	heights: Float32Array;
	kinds: Uint8Array;
	blocked: Uint8Array;
}

export function gridIndex(grid: GridSpec, east: number, north: number): number {
	const column = Math.floor(east - grid.minEast);
	const row = Math.floor(grid.maxNorth - north);
	return column < 0 || column >= grid.width || row < 0 || row >= grid.height ? -1 : row * grid.width + column;
}

export function isBlocked(grid: GridSpec, ground: Ground, east: number, north: number): boolean {
	const index = gridIndex(grid, east, north);
	return index < 0 || ground.blocked[index] === 1;
}

export function sampleTriangle([a, b, c]: Triangle, east: number, north: number): number | undefined {
	const abx = b[0] - a[0];
	const aby = b[1] - a[1];
	const acx = c[0] - a[0];
	const acy = c[1] - a[1];
	const det = abx * acy - aby * acx;
	if (Math.abs(det) < 1e-10) return undefined;
	const x = east - a[0];
	const y = north - a[1];
	const u = (x * acy - y * acx) / det;
	const v = (abx * y - aby * x) / det;
	if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) return undefined;
	return a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]);
}

function rasterize(grid: GridSpec, triangle: Triangle, visit: (index: number, east: number, north: number) => void) {
	const [a, b, c] = triangle;
	const minCol = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) - grid.minEast));
	const maxCol = Math.min(grid.width - 1, Math.floor(Math.max(a[0], b[0], c[0]) - grid.minEast));
	const minRow = Math.max(0, Math.floor(grid.maxNorth - Math.max(a[1], b[1], c[1])));
	const maxRow = Math.min(grid.height - 1, Math.floor(grid.maxNorth - Math.min(a[1], b[1], c[1])));
	for (let row = minRow; row <= maxRow; row++) {
		for (let col = minCol; col <= maxCol; col++) {
			visit(row * grid.width + col, grid.minEast + col + 0.5, grid.maxNorth - row - 0.5);
		}
	}
}

function overlapsCell(triangle: Triangle, east: number, north: number): boolean {
	// The raster bounds test the cell axes. Test each triangle edge axis as well.
	const [a, b, c] = triangle;
	const edges = [
		[a, b],
		[b, c],
		[c, a],
	] as const;
	for (const [start, end] of edges) {
		const x = end[1] - start[1];
		const y = start[0] - end[0];
		const center = east * x + north * y;
		const radius = (Math.abs(x) + Math.abs(y)) / 2;
		const pa = a[0] * x + a[1] * y;
		const pb = b[0] * x + b[1] * y;
		const pc = c[0] * x + c[1] * y;
		if (Math.max(pa, pb, pc) < center - radius || Math.min(pa, pb, pc) > center + radius) return false;
	}
	return true;
}

function fillHeights(grid: GridSpec, heights: Float32Array): void {
	const queue: number[] = [];
	for (let i = 0; i < heights.length; i++) {
		if (Number.isFinite(heights[i])) queue.push(i);
	}
	if (queue.length === 0) throw new Error("No road heights in grid");
	for (let head = 0; head < queue.length; head++) {
		const index = queue[head];
		if (index === undefined) throw new Error("Missing height queue entry");
		const value = heights[index];
		if (value === undefined) throw new Error("Missing height");
		for (const neighbor of [
			index % grid.width > 0 ? index - 1 : -1,
			index % grid.width < grid.width - 1 ? index + 1 : -1,
			index - grid.width,
			index + grid.width,
		]) {
			if (Number.isNaN(heights[neighbor])) {
				heights[neighbor] = value;
				queue.push(neighbor);
			}
		}
	}
}

export function buildGround(grid: GridSpec, roads: readonly RoadTriangle[], buildings: readonly Triangle[]): Ground {
	const count = grid.width * grid.height;
	const heights = new Float32Array(count).fill(NaN);
	const kinds = new Uint8Array(count);
	const blocked = new Uint8Array(count);
	for (const { positions, kind } of roads) {
		rasterize(grid, positions, (index, east, north) => {
			const up = sampleTriangle(positions, east, north);
			if (up === undefined) return;
			const previous = heights[index] ?? NaN;
			if (Number.isNaN(previous) || up >= previous) {
				heights[index] = up;
				kinds[index] = kind;
			}
		});
	}
	fillHeights(grid, heights);
	for (const triangle of buildings) {
		rasterize(grid, triangle, (index, east, north) => {
			if (overlapsCell(triangle, east, north)) blocked[index] = 1;
		});
	}
	return { heights, kinds, blocked };
}
