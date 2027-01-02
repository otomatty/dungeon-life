// Finding the way through the village, from tile to tile.
// This module has no rendering dependencies, so it can be unit-tested.

import { isWithinStride, MAP_WIDTH, WAYS, type Blocked, type TilePos, type Valley } from "./map.ts";

/** The land as people walk on it: see Farm, which changes both as the wasteland is cleared. */
export interface Ways {
	readonly tiles: Valley;
	readonly blocked: Blocked;
}

const keyOf = ({ tx, tz }: TilePos) => tz * MAP_WIDTH + tx;

/**
 * The shortest way from a tile to the nearest one that will do: the tiles to walk over, without the
 * one to start from. Empty when that one will do already, null when none that will do can be reached.
 */
export function findRoute(ways: Ways, from: TilePos, willDo: (tile: TilePos) => boolean): TilePos[] | null {
	/** For every tile that has been reached: the one before it. */
	const cameFrom = new Map<number, TilePos | null>([[keyOf(from), null]]);
	const queue: TilePos[] = [from];
	for (const tile of queue) {
		if (willDo(tile)) {
			const route: TilePos[] = [];
			for (let step = tile; step !== from; step = cameFrom.get(keyOf(step)) ?? from) route.unshift(step);
			return route;
		}
		for (const [dx, dz] of WAYS) {
			const next = { tx: tile.tx + dx, tz: tile.tz + dz };
			if (ways.blocked[next.tz]?.[next.tx] !== false || cameFrom.has(keyOf(next))) continue;
			if (!isWithinStride(ways.tiles, tile, dx, dz)) continue;
			cameFrom.set(keyOf(next), tile);
			queue.push(next);
		}
	}
	return null;
}

/** True when someone on the first tile has the second right beside them, within arm's reach. */
export function isBeside(ways: Ways, from: TilePos, other: TilePos): boolean {
	const dx = other.tx - from.tx;
	const dz = other.tz - from.tz;
	return Math.abs(dx) + Math.abs(dz) === 1 && isWithinStride(ways.tiles, from, dx, dz);
}
