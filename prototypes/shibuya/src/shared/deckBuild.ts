import { DECK_STEP, ENTRANCE, ENTRANCE_HEIGHT, deckHeight, isEntrance, type Deck } from "./deck.ts";
import type { Triangle } from "./geo.ts";
import { neighbors, rasterize, sampleTriangle, type GridSpec, type Ground } from "./grid.ts";
import { cross, normalize, subtract } from "./planes.ts";

export function surfaceUp([a, b, c]: Triangle): number {
	return normalize(cross(subtract(b, a), subtract(c, a)))[2];
}

function heightInCell(triangle: Triangle, east: number, north: number): number | undefined {
	const center = sampleTriangle(triangle, east, north);
	if (center !== undefined) return center;
	// Narrow treads can cross a cell without covering its center.
	let polygon = [...triangle];
	for (const [axis, boundary, sign] of [
		[0, east - 0.5, 1],
		[0, east + 0.5, -1],
		[1, north - 0.5, 1],
		[1, north + 0.5, -1],
	] as const) {
		const clipped = [];
		for (const [i, a] of polygon.entries()) {
			const b = polygon[(i + 1) % polygon.length];
			if (b === undefined) continue;
			const first = (a[axis] - boundary) * sign;
			const second = (b[axis] - boundary) * sign;
			if (first >= 0) clipped.push(a);
			if (first < 0 !== second < 0) {
				const t = first / (first - second);
				clipped.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t] as const);
			}
		}
		if (clipped.length < 3) return undefined;
		polygon = clipped;
	}
	let area = 0;
	let integral = 0;
	const first = polygon[0];
	if (first === undefined) return undefined;
	for (let i = 1; i + 1 < polygon.length; i++) {
		const b = polygon[i];
		const c = polygon[i + 1];
		if (b === undefined || c === undefined) continue;
		const weight = cross(subtract(b, first), subtract(c, first))[2];
		area += weight;
		integral += (weight * (first[2] + b[2] + c[2])) / 3;
	}
	return area > 1e-8 ? integral / area : undefined;
}

export function rasterDeck(grid: GridSpec, ground: Ground, sources: readonly (readonly Triangle[])[]) {
	const heights = new Float32Array(grid.width * grid.height).fill(NaN);
	const owners = new Int32Array(heights.length).fill(-1);
	for (const [owner, triangles] of sources.entries()) {
		for (const triangle of triangles) {
			if (surfaceUp(triangle) < 0.5) continue;
			rasterize(grid, triangle, (cell, east, north) => {
				const y = heightInCell(triangle, east, north);
				const previous = heights[cell] ?? NaN;
				if (y === undefined || y < (ground.heights[cell] ?? 0) - ENTRANCE_HEIGHT || y <= previous) return;
				heights[cell] = y;
				owners[cell] = owner;
			});
		}
	}
	const original = heights.slice();
	const originalOwners = owners.slice();
	for (const [cell, height] of original.entries()) {
		if (Number.isFinite(height) || ground.blocked[cell] !== 0) continue;
		const col = cell % grid.width;
		const row = Math.floor(cell / grid.width);
		let best = Infinity;
		let highest = -Infinity;
		let source = -1;
		for (let dz = -1; dz <= 1; dz++) {
			for (let dx = -1; dx <= 1; dx++) {
				const x = col + dx;
				const distance = dx * dx + dz * dz;
				if (x < 0 || x >= grid.width || distance > best) continue;
				const near = (row + dz) * grid.width + x;
				const y = original[near] ?? NaN;
				if (!Number.isFinite(y) || y < (ground.heights[cell] ?? 0) - ENTRANCE_HEIGHT) continue;
				if (distance === best && y <= highest) continue;
				highest = y;
				source = originalOwners[near] ?? -1;
				best = distance;
			}
		}
		if (Number.isFinite(highest)) {
			heights[cell] = highest;
			owners[cell] = source;
		}
	}
	const deck = { heights, flags: new Uint8Array(heights.length) };
	markEntrances(deck, ground);
	return { ...deck, owners };
}

function markEntrances(deck: Deck, ground: Ground): void {
	for (const [cell, y] of deck.heights.entries()) {
		if (Math.abs(y - (ground.heights[cell] ?? NaN)) <= ENTRANCE_HEIGHT) deck.flags[cell] = ENTRANCE;
	}
}

function groups(grid: GridSpec, deck: Deck, allowed: (cell: number) => boolean, seeds: Iterable<number>) {
	const visited = new Set<number>();
	const result: number[][] = [];
	for (const seed of seeds) {
		if (visited.has(seed) || !allowed(seed)) continue;
		const cells = [seed];
		visited.add(seed);
		for (const cell of cells) {
			const y = deckHeight(deck, cell);
			for (const next of neighbors(cell, grid.width)) {
				if (visited.has(next) || !allowed(next) || !(Math.abs(deckHeight(deck, next) - y) <= DECK_STEP)) continue;
				visited.add(next);
				cells.push(next);
			}
		}
		result.push(cells);
	}
	return result;
}

export function deckComponents(grid: GridSpec, deck: Deck) {
	return groups(grid, deck, (cell) => Number.isFinite(deckHeight(deck, cell)), deck.heights.keys());
}

export function pruneDeck(grid: GridSpec, deck: Deck, reachable: Uint8Array) {
	const components = deckComponents(grid, deck);
	const kept = [];
	let removed = 0;
	for (const cells of components) {
		if (cells.some((cell) => reachable[cell + deck.heights.length] === 1)) {
			kept.push(cells);
			continue;
		}
		for (const cell of cells) {
			deck.heights[cell] = NaN;
			deck.flags[cell] = 0;
		}
		removed++;
	}
	return { kept, removed };
}

export function entranceGroups(grid: GridSpec, deck: Deck, cells: readonly number[]) {
	const eligible = new Set(cells.filter((cell) => isEntrance(deck, cell)));
	return groups(grid, deck, (cell) => eligible.has(cell), eligible);
}

export interface DeckStair {
	top: number;
	dx: number;
	dz: number;
	length: number;
	high: number;
	low: number;
}

const DIRECTIONS = [
	[-1, 0],
	[1, 0],
	[0, -1],
	[0, 1],
] as const;

function stairCell(grid: GridSpec, { top, dx, dz }: DeckStair, step: number, lateral: number): number {
	const x = (top % grid.width) + dx * step + dz * lateral;
	const z = Math.floor(top / grid.width) + dz * step - dx * lateral;
	return x >= 0 && x < grid.width && z >= 0 && z < grid.height ? z * grid.width + x : -1;
}

function stairFrom(
	grid: GridSpec,
	ground: Ground,
	deck: Deck,
	reachable: Uint8Array,
	stair: DeckStair,
	overhead?: Float32Array,
): DeckStair | null {
	for (let step = 1; step < Math.max(grid.width, grid.height); step++) {
		const center = stairCell(grid, stair, step, 0);
		const low = ground.heights[center] ?? NaN;
		const rise = stair.high - low;
		for (const side of [-1, 0, 1]) {
			const cell = stairCell(grid, stair, step, side);
			if (ground.blocked[cell] !== 0 || Number.isFinite(deckHeight(deck, cell))) return null;
		}
		if (rise <= 0) return null;
		if (Math.ceil((rise - 1e-6) / 0.6) !== step || !reachable[center]) continue;
		let clear = true;
		for (let i = 1; i <= step && clear; i++) {
			const y = stair.high - (rise * i) / step;
			for (const side of [-1, 0, 1]) {
				const cell = stairCell(grid, stair, i, side);
				const groundY = ground.heights[cell] ?? Infinity;
				if (groundY - y > ENTRANCE_HEIGHT || (overhead?.[cell] ?? -Infinity) >= y) clear = false;
			}
		}
		if (!clear) continue;
		// Leave a clear approach on the far end of the staircase.
		const approach = stairCell(grid, stair, step + 1, 0);
		if (!reachable[approach] || Number.isFinite(deckHeight(deck, approach))) continue;
		return { ...stair, length: step, low };
	}
	return null;
}

export function addDeckStairs(
	grid: GridSpec,
	ground: Ground,
	deck: Deck,
	reachable: Uint8Array,
	overhead?: Float32Array,
) {
	const components = deckComponents(grid, deck).map((cells) => {
		const original = entranceGroups(grid, deck, cells);
		const stairs: DeckStair[] = [];
		const entrances = original.flat();
		while (original.length + stairs.length < 2) {
			let chosen: DeckStair | undefined;
			let best = -Infinity;
			for (const top of cells) {
				const high = deckHeight(deck, top);
				if (high - (ground.heights[top] ?? Infinity) <= ENTRANCE_HEIGHT) continue;
				for (const [dx, dz] of DIRECTIONS) {
					const stair = stairFrom(grid, ground, deck, reachable, { top, dx, dz, high, length: 0, low: 0 }, overhead);
					if (!stair) continue;
					const bottom = stairCell(grid, stair, stair.length, 0);
					let distance = Infinity;
					for (const entry of entrances) {
						distance = Math.min(
							distance,
							Math.hypot(
								(bottom % grid.width) - (entry % grid.width),
								Math.floor(bottom / grid.width) - Math.floor(entry / grid.width),
							),
						);
					}
					if (distance <= 2 || distance < best || (distance === best && chosen && stair.length >= chosen.length))
						continue;
					best = distance;
					chosen = stair;
				}
			}
			if (!chosen) break;
			stairs.push(chosen);
			entrances.push(stairCell(grid, chosen, chosen.length, 0));
			for (let step = 1; step <= chosen.length; step++) {
				const height = chosen.high + ((chosen.low - chosen.high) * step) / chosen.length;
				for (const side of [-1, 0, 1]) {
					deck.heights[stairCell(grid, chosen, step, side)] = height;
				}
			}
		}
		return { cells, original, stairs };
	});
	markEntrances(deck, ground);
	return components;
}
