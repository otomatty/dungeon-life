// Ground, wall and roof textures. Every tile is 32 pixels per world unit and repeats seamlessly.

import { clampedAt as at, hash, hex, Img, mix, noise, ramp, random, shade, type Ramp, type Rgb } from "./pixels.ts";

export const TILE = 32;

const GRASS = ramp("#2c5a2b", "#3b7433", "#4d8d3a", "#63a444", "#7dba52");
const FALLS = ramp("#3d7fa3", "#6aa9c4", "#9ccbdc", "#cbe6ee", "#f2fafb");
const STUBBLE = ramp("#3f3d20", "#55502a", "#6d6535", "#867a43", "#a39455");
/** Close to the greens of the kit's meadow, which the cleared land lies next to. */
const TURF = ramp("#46601c", "#53701f", "#5d7c20", "#66841f", "#73912a");
const DIRT = ramp("#5f4129", "#765335", "#8c6644", "#a27b57", "#b8926c");
const COBBLE = ramp("#4a4741", "#66625a", "#837e72", "#9f998a", "#bab4a3");
const ROCK = ramp("#34363e", "#4a4d57", "#636671", "#7d808b", "#989ba5");
const PLASTER = ramp("#a89a7c", "#c2b494", "#d8cbac", "#e8dec3");
const TIMBER = ramp("#2e1c10", "#452a18", "#5e3b22", "#784e2e", "#93653f");
const WATER = ramp("#1d4f7a", "#266594", "#317cae", "#4595c4", "#7fbfe0");
export const SLATE = ramp("#1f2f40", "#2b4157", "#3a566f", "#4c6d8a", "#6687a4");
export const TERRACOTTA = ramp("#63291d", "#7e3626", "#9a4631", "#b45b40", "#cb7853");
const MORTAR = hex("#2f2c2a");

export function grass(seed: number, flowers = 0): Img {
	const img = new Img(TILE, TILE);
	const rand = random(seed);
	img.each((x, y) => shade(GRASS, 0.3 + noise(x, y, TILE, seed) * 0.5, x, y, 0.8));
	// Blades: a short bright stroke with a dark pixel beside its foot.
	for (let i = 0; i < 24; i++) {
		const x = Math.floor(rand() * TILE);
		const y = Math.floor(rand() * TILE);
		const height = 2 + Math.floor(rand() * 3);
		for (let k = 0; k < height; k++) img.wrap(x, y - k, at(GRASS, k === height - 1 ? 4 : 3));
		img.wrap(x + 1, y, at(GRASS, 0));
	}
	const petals = [hex("#f4f1e4"), hex("#f2d24b"), hex("#e98fb0")];
	for (let i = 0; i < flowers; i++) {
		const x = Math.floor(rand() * TILE);
		const y = Math.floor(rand() * TILE);
		const petal = at(petals, Math.floor(rand() * petals.length));
		for (const [dx, dy] of [
			[0, -1],
			[-1, 0],
			[1, 0],
			[0, 1],
		] as const)
			img.wrap(x + dx, y + dy, petal);
		img.wrap(x, y, hex("#c9812a"));
		img.wrap(x, y + 2, at(GRASS, 0));
	}
	return img;
}

export function dirt(seed: number): Img {
	const img = new Img(TILE, TILE);
	const rand = random(seed);
	img.each((x, y) => shade(DIRT, 0.3 + noise(x, y, TILE, seed) * 0.55, x, y, 0.8));
	for (let i = 0; i < 9; i++) {
		const x = Math.floor(rand() * TILE);
		const y = Math.floor(rand() * TILE);
		img.wrap(x, y, at(DIRT, 4));
		img.wrap(x + 1, y, at(DIRT, 4));
		img.wrap(x, y + 1, at(DIRT, 3));
		img.wrap(x + 1, y + 1, at(DIRT, 0));
		img.wrap(x + 2, y + 1, at(DIRT, 0));
	}
	return img;
}

/** Water falling over a ledge: bright streaks from top to bottom. */
export function waterfall(seed: number): Img {
	const img = new Img(TILE, TILE);
	img.each((x, y) => {
		// Squeezed across and drawn out downwards, the noise turns into threads of water.
		const threads = noise((x * 3) % TILE, Math.floor(y / 4), TILE, seed);
		const spray = noise(x, y, TILE, seed + 3);
		return shade(FALLS, 0.2 + threads * 0.65 + spray * 0.2, x, y, 0.5);
	});
	return img;
}

/** Ground that nobody has worked for years: dry grass, bare patches and pebbles. */
export function wild(seed: number): Img {
	const img = new Img(TILE, TILE);
	const rand = random(seed);
	img.each((x, y) => {
		const bare = noise(x, y, TILE, seed + 7);
		const light = 0.15 + noise(x, y, TILE, seed) * 0.6;
		return bare > 0.6 ? shade(DIRT, light * 0.8, x, y, 0.8) : shade(STUBBLE, light, x, y, 0.9);
	});
	for (let i = 0; i < 26; i++) {
		const x = Math.floor(rand() * TILE);
		const y = Math.floor(rand() * TILE);
		const height = 2 + Math.floor(rand() * 3);
		for (let k = 0; k < height; k++) img.wrap(x, y - k, at(STUBBLE, k === height - 1 ? 4 : 3));
		img.wrap(x + 1, y, at(STUBBLE, 0));
	}
	return img;
}

/** The same ground once the weeds are gone: short turf with bare, worked earth showing through. */
export function cleared(seed: number): Img {
	const img = new Img(TILE, TILE);
	const rand = random(seed);
	img.each((x, y) => {
		const bare = noise(x, y, TILE, seed + 7);
		const light = 0.2 + noise(x, y, TILE, seed) * 0.6;
		const turf = shade(TURF, light, x, y, 0.8);
		// The earth only shines through: strong patches would betray that every tile has the same picture.
		return bare > 0.58 ? mix(turf, shade(DIRT, light * 0.8, x, y, 0.8), 0.45) : turf;
	});
	// The stubble the sickle leaves.
	for (let i = 0; i < 14; i++) {
		const x = Math.floor(rand() * TILE);
		const y = Math.floor(rand() * TILE);
		img.wrap(x, y, at(TURF, 4));
		img.wrap(x, y + 1, at(TURF, 0));
	}
	return img;
}

/** Four corners that frame one tile, lying on the ground. */
export function tileMark(): Img {
	const img = new Img(TILE, TILE);
	const arm = 8;
	const frame = (inset: number, width: number, color: Rgb) => {
		const far = TILE - inset - width;
		const length = arm - inset;
		for (const x of [inset, TILE - inset - length]) for (const y of [inset, far]) img.rect(x, y, length, width, color);
		for (const x of [inset, far]) for (const y of [inset, TILE - inset - length]) img.rect(x, y, width, length, color);
	};
	frame(0, 4, hex("#3a2a14"));
	frame(1, 2, hex("#fff3c4"));
	return img;
}

interface MasonryOptions {
	/** Height of each course of stones, top to bottom. */
	rows: readonly number[];
	minWidth: number;
	maxWidth: number;
	colors: Ramp;
	seed: number;
	/** Top of the first course (defaults to 0). */
	top?: number;
}

/** Courses of stones with mortar between them; wraps horizontally so the texture tiles. */
export function masonry(img: Img, options: MasonryOptions) {
	const rand = random(options.seed);
	let top = options.top ?? 0;
	for (const rowHeight of options.rows) {
		let x = Math.floor(rand() * options.maxWidth);
		const end = x + img.width;
		while (x < end) {
			let width = options.minWidth + Math.floor(rand() * (options.maxWidth - options.minWidth + 1));
			if (end - (x + width) < options.minWidth) width = end - x;
			const base = 0.3 + rand() * 0.35;
			for (let ly = 0; ly < rowHeight; ly++) {
				for (let lx = 0; lx < width; lx++) {
					const px = x + lx;
					const py = top + ly;
					const corner = (lx === 0 || lx === width - 2) && (ly === 0 || ly === rowHeight - 2);
					if (lx === width - 1 || ly === rowHeight - 1 || corner) {
						img.wrap(px, py, MORTAR);
						continue;
					}
					let light = base + (noise(px, py, img.width, options.seed) - 0.5) * 0.25;
					if (ly === 0 || lx === 0) light += 0.2;
					if (ly === rowHeight - 2 || lx === width - 2) light -= 0.2;
					img.wrap(px, py, shade(options.colors, light, px, py, 0.5));
				}
			}
			x += width;
		}
		top += rowHeight;
	}
}

export function cobble(seed: number): Img {
	const img = new Img(TILE, TILE);
	masonry(img, { rows: [8, 8, 8, 8], minWidth: 7, maxWidth: 11, colors: COBBLE, seed });
	return img;
}

/** Large rough blocks: cliff faces, the base slab and chimneys. */
export function rockWall(seed: number): Img {
	const img = new Img(TILE, TILE);
	masonry(img, { rows: [11, 10, 11], minWidth: 11, maxWidth: 19, colors: ROCK, seed });
	const rand = random(seed + 9);
	for (let i = 0; i < 10; i++) img.wrap(rand() * TILE, rand() * TILE, hex("#4f6b3a"));
	return img;
}

/** A timber beam; the long edge towards the light is brighter. */
function beam(img: Img, x: number, y: number, width: number, height: number, seed: number) {
	const vertical = height > width;
	const thickness = vertical ? width : height;
	for (let py = y; py < y + height; py++) {
		for (let px = x; px < x + width; px++) {
			const across = vertical ? px - x : py - y;
			const along = vertical ? py : px;
			let light = across === 0 ? 0.8 : across === thickness - 1 ? 0.15 : 0.5;
			if (hash(vertical ? px : Math.floor(along / 3), vertical ? Math.floor(along / 3) : py, seed) > 0.8) light -= 0.2;
			img.set(px, py, shade(TIMBER, light, px, py, 0.3));
		}
	}
}

function plaster(img: Img, seed: number) {
	img.each((x, y) => shade(PLASTER, 0.6 + (noise(x, y, TILE, seed) - 0.5) * 0.7, x, y, 0.6));
}

/** Ground-floor wall panel (1 x 1.5 units): plaster in a timber frame on a stone footing. */
export function wallGround(seed: number): Img {
	const img = new Img(TILE, 48);
	plaster(img, seed);
	masonry(img, { rows: [6, 6], minWidth: 9, maxWidth: 14, colors: COBBLE, seed: seed + 1, top: 36 });
	beam(img, 0, 0, 3, 36, seed);
	beam(img, 0, 0, TILE, 3, seed + 2);
	beam(img, 0, 33, TILE, 3, seed + 3);
	return img;
}

/** Upper-floor wall panel (1 x 1.5 units): plaster with a rail and a diagonal brace. */
export function wallUpper(seed: number): Img {
	const img = new Img(TILE, 48);
	plaster(img, seed);
	// The diagonal brace, three pixels thick.
	for (let x = 3; x < TILE; x++) {
		const y = Math.round(44 - ((x - 3) / (TILE - 4)) * 17);
		img.set(x, y - 1, at(TIMBER, 4));
		img.set(x, y, at(TIMBER, 2));
		img.set(x, y + 1, at(TIMBER, 0));
	}
	beam(img, 0, 0, 3, 48, seed);
	beam(img, 0, 0, TILE, 3, seed + 2);
	beam(img, 0, 23, TILE, 3, seed + 3);
	beam(img, 0, 45, TILE, 3, seed + 4);
	return img;
}

/** Overlapping roof tiles with rounded lower edges, each a slightly different shade. */
export function roof(colors: Ramp, seed: number): Img {
	const img = new Img(TILE, TILE);
	img.each((x, y) => {
		const row = Math.floor(y / 8);
		const ly = y % 8;
		const shifted = x + (row % 2) * 4;
		const lx = shifted % 8;
		const tone = 0.45 + hash(Math.floor(shifted / 8) % 4, row, seed) * 0.3;
		// The lower corners of each tile are cut away, which shows the shadow underneath it.
		const inset = ly === 7 ? 2 : ly === 6 ? 1 : 0;
		if (lx < inset || lx > 7 - inset) return at(colors, 0);
		if (ly === 0) return shade(colors, 0.12, x, y, 0.4);
		let light = tone;
		if (ly === 1) light -= 0.16;
		else if (ly === 2 || ly === 3) light += 0.14;
		else if (ly === 7) light -= 0.3;
		if (lx === 7 - inset) light -= 0.24;
		else if (lx === inset) light += 0.1;
		return shade(colors, light, x, y, 0.5);
	});
	return img;
}

export function planks(seed: number): Img {
	const img = new Img(TILE, TILE);
	img.each((x, y) => {
		const board = Math.floor(y / 8);
		const ly = y % 8;
		if (ly === 7) return at(TIMBER, 0);
		const joint = (x + board * 13) % TILE === 0;
		let light = 0.55 + (noise(x * 0.35, y * 3 + board * 40, TILE, seed) - 0.5) * 0.6 + hash(board, 0, seed) * 0.15;
		if (ly === 0) light += 0.2;
		if (ly === 6 || joint) light -= 0.25;
		return shade(TIMBER, light, x, y, 0.5);
	});
	for (let board = 0; board < 4; board++) {
		img.wrap(board * 13 + 2, board * 8 + 3, at(TIMBER, 0));
		img.wrap(board * 13 - 3, board * 8 + 3, at(TIMBER, 0));
	}
	return img;
}

/** Two tiles wide and one tall, so the ripples do not repeat too obviously. */
export function water(seed: number): Img {
	const img = new Img(TILE * 2, TILE);
	const rand = random(seed);
	img.each((x, y) => shade(WATER, 0.25 + noise(x, y * 2, TILE * 2, seed) * 0.5, x, y, 0.9));
	for (let i = 0; i < 16; i++) {
		const x = Math.floor(rand() * img.width);
		const y = Math.floor(rand() * img.height);
		const length = 3 + Math.floor(rand() * 5);
		for (let k = 0; k < length; k++) img.wrap(x + k, y, at(WATER, k === 0 || k === length - 1 ? 3 : 4));
		for (let k = 1; k < length; k++) img.wrap(x + k + 1, y + 1, at(WATER, 0));
	}
	return img;
}

/** A plank door in a timber frame (1 x 1.5 units). */
export function door(seed: number): Img {
	const img = new Img(TILE, 48);
	const iron = ramp("#1e2026", "#3a3d47", "#5c606c");
	img.each((x, y) => {
		const arch = y < 6 && Math.hypot(x - 15.5, y - 14) > 14.5;
		if (x < 3 || x > 28 || y < 3 || arch) return shade(TIMBER, x < 3 || y < 2 ? 0.7 : 0.3, x, y, 0.3);
		if (y > 44) return shade(COBBLE, 0.6, x, y, 0.5);
		const lx = (x - 3) % 5;
		if (lx === 4) return at(TIMBER, 0);
		const light = 0.5 + (noise(x * 3, y * 0.4, TILE, seed) - 0.5) * 0.5 + (lx === 0 ? 0.15 : 0);
		return shade(TIMBER, light - (x > 20 ? 0.08 : 0), x, y, 0.5);
	});
	for (const y of [13, 33]) {
		for (let x = 3; x <= 28; x++) {
			img.set(x, y, at(iron, 2));
			img.set(x, y + 1, at(iron, 1));
			img.set(x, y + 2, at(iron, 0));
			if (x % 6 === 5) img.set(x, y + 1, at(iron, 2));
		}
	}
	for (const [dx, dy] of [
		[0, 0],
		[1, 0],
		[2, 0],
		[0, 1],
		[2, 1],
		[0, 2],
		[1, 2],
		[2, 2],
	] as const) {
		img.set(22 + dx, 23 + dy, hex("#d9b25a"));
	}
	return img;
}

/**
 * A shuttered window with a flower box (1 x 1 unit). Returns the picture and a mask that is
 * white where the glass is, used to light the window from inside at night.
 */
export function windowPane(seed: number): { image: Img; glow: Img } {
	const image = new Img(TILE, TILE);
	const glow = new Img(TILE, TILE);
	glow.rect(0, 0, TILE, TILE, [0, 0, 0]);
	const shutter = ramp("#1f4a33", "#2c6444", "#3d8058", "#55996c");
	const glass = ramp("#22303f", "#33485c", "#4a657c", "#7b9bb0");
	const rand = random(seed);

	for (const left of [2, 24]) {
		for (let y = 5; y <= 24; y++) {
			for (let x = left; x < left + 6; x++) {
				const edge = x === left || x === left + 5 || y === 5 || y === 24;
				image.set(x, y, edge ? at(shutter, 0) : at(shutter, (y - 5) % 3 === 0 ? 1 : (y - 5) % 3 === 1 ? 3 : 2));
			}
		}
	}
	for (let y = 4; y <= 25; y++) {
		for (let x = 8; x <= 23; x++) {
			const frame = x < 10 || x > 21 || y < 6 || y > 23 || x === 15 || x === 16 || y === 14 || y === 15;
			if (frame) {
				image.set(x, y, shade(TIMBER, x === 8 || y === 4 ? 0.75 : 0.35, x, y, 0.3));
				continue;
			}
			// A diagonal glint across each pane.
			const glint = (x + y) % 9 < 2 ? 3 : (x + y) % 9 < 4 ? 2 : 1;
			image.set(x, y, at(glass, glint));
			glow.set(x, y, [255, 255, 255]);
		}
	}
	for (let y = 26; y <= 30; y++) {
		for (let x = 6; x <= 25; x++) image.set(x, y, shade(TIMBER, y === 26 ? 0.8 : y === 30 ? 0.15 : 0.5, x, y, 0.3));
	}
	const blooms = [hex("#d9435e"), hex("#f0c843"), hex("#f1eee2"), hex("#e58bb0")];
	for (let x = 7; x <= 24; x++) {
		const height = 2 + Math.floor(rand() * 3);
		for (let k = 0; k < height; k++) image.set(x, 26 - k, at(GRASS, 1 + Math.floor(rand() * 3)));
		if (rand() < 0.45) image.set(x, 26 - height, at(blooms, Math.floor(rand() * blooms.length)));
	}
	return { image, glow };
}

export const palettes = { GRASS, DIRT, COBBLE, ROCK, TIMBER, PLASTER };
export type { Rgb };
