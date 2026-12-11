export interface Rectangle {
	width: number;
	height: number;
}

export interface Placement extends Rectangle {
	x: number;
	y: number;
}

const MAX_ATLAS_SIZE = 4096;

export class AtlasOverflow extends Error {
	constructor() {
		super("Atlas rectangles do not fit in 4096 × 4096");
	}
}

function sortRectangles(rectangles: readonly Rectangle[]) {
	const sorted = rectangles.map((rectangle, index) => {
		if (rectangle.width > MAX_ATLAS_SIZE || rectangle.height > MAX_ATLAS_SIZE) throw new AtlasOverflow();
		if (
			!Number.isSafeInteger(rectangle.width) ||
			!Number.isSafeInteger(rectangle.height) ||
			rectangle.width < 1 ||
			rectangle.height < 1
		)
			throw new Error("Invalid atlas rectangle");
		return { ...rectangle, index };
	});
	sorted.sort((a, b) => b.height - a.height || b.width - a.width || a.index - b.index);
	return sorted;
}

function packShelves(sorted: ReturnType<typeof sortRectangles>, maxWidth: number, maxHeight: number) {
	const shelves: { y: number; height: number; used: number }[] = [];
	const placements: Placement[] = [];
	let bottom = 0;
	let right = 0;
	for (const { width, height, index } of sorted) {
		if (width > maxWidth) return null;
		let shelf = shelves.find(({ used }) => used + width <= maxWidth);
		if (!shelf) {
			if (bottom + height > maxHeight) return null;
			shelf = { y: bottom, height, used: 0 };
			shelves.push(shelf);
			bottom += shelf.height;
		}
		placements[index] = { x: shelf.used, y: shelf.y, width, height };
		shelf.used += width;
		right = Math.max(right, shelf.used);
	}
	return { width: Math.max(1, right), height: Math.max(1, bottom), placements };
}

export function packAtlas(rectangles: readonly Rectangle[]): { size: number; placements: Placement[] } {
	const sorted = sortRectangles(rectangles);
	for (const size of [1024, 2048, MAX_ATLAS_SIZE]) {
		const packed = packShelves(sorted, size, size);
		if (packed) return { size, placements: packed.placements };
	}
	throw new AtlasOverflow();
}

export function packSheet(rectangles: readonly Rectangle[]) {
	const sorted = sortRectangles(rectangles);
	const widest = sorted.reduce((max, { width }) => Math.max(max, width), 1);
	let best: ReturnType<typeof packShelves> = null;
	// A sheet is cropped to its contents. Try several shelf widths to reduce the gaps.
	for (let width = widest; ; width = Math.min(MAX_ATLAS_SIZE, Math.ceil(width * 1.5))) {
		const packed = packShelves(sorted, width, MAX_ATLAS_SIZE);
		if (packed && (!best || packed.width * packed.height < best.width * best.height)) best = packed;
		if (width === MAX_ATLAS_SIZE) break;
	}
	if (!best) throw new AtlasOverflow();
	return best;
}
