import type { ChunkLocation } from "./chunkFormat.ts";
import type { Point } from "./orbit.ts";
import type { Quality } from "./quality.ts";

export const DEFAULT_DISTANCE = 26;
export const FOG_NEAR_FACTOR = 1.6;
export const FOG_FAR_FACTOR = 5;
export const MAX_CHUNK_LOADS = 2;

const DISTANCES = {
	low: { load: 28, unload: 40 },
	mid: { load: 36, unload: 50 },
	high: { load: 48, unload: 64 },
};
const ZOOM_LOAD_FACTOR = 1.5;

export function chunkSelection(
	chunks: readonly ChunkLocation[],
	metersPerUnit: number,
	player: Point,
	quality: Quality,
	cameraDistance: number,
	fogEnd = cameraDistance * FOG_FAR_FACTOR,
) {
	const extra = Math.max(0, cameraDistance - DEFAULT_DISTANCE) * ZOOM_LOAD_FACTOR;
	const loadDistance = Math.min(fogEnd, DISTANCES[quality].load + extra);
	const unloadDistance = Math.min(fogEnd, DISTANCES[quality].unload + extra);
	const load: { chunk: ChunkLocation; distance: number }[] = [];
	const unload = new Set<string>();
	for (const chunk of chunks) {
		const west = chunk.minEast / metersPerUnit;
		const north = -chunk.maxNorth / metersPerUnit;
		const size = chunk.size / metersPerUnit;
		const distance = Math.hypot(
			Math.max(west - player.x, 0, player.x - west - size),
			Math.max(north - player.z, 0, player.z - north - size),
		);
		if (distance <= loadDistance) load.push({ chunk, distance });
		if (distance > unloadDistance) unload.add(chunk.id);
	}
	load.sort((a, b) => a.distance - b.distance);
	return { load: load.map(({ chunk }) => chunk), unload };
}
