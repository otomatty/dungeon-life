// Standing sprites: trees, plants, rocks and street furniture. Lit from the upper left.

import { clampedAt as at, hash, hex, Img, noise, ramp, random, shade, type Ramp } from "./pixels.ts";
import { masonry, palettes, TERRACOTTA } from "./tiles.ts";

const LEAF = ramp("#173a24", "#23552c", "#347336", "#4d9343", "#70b256", "#98cf6e");
const AUTUMN = ramp("#5c2414", "#8a3a18", "#b5581c", "#d88226", "#efb03d", "#f6d36a");
const PINE = ramp("#0f2a22", "#17402f", "#22573a", "#30704a", "#46895a");
const BARK = ramp("#2b1a10", "#432a19", "#5c3c24", "#775132", "#916845");
const IRON = ramp("#15171c", "#2a2d35", "#444854", "#666b78");
const OUTLINE = hex("#141a17");
const { COBBLE, TIMBER } = palettes;
/** Boulders are a warmer grey than the cliffs, so moonlight does not turn them bright blue. */
const BOULDER = ramp("#39383a", "#525052", "#6e6b69", "#8b8883", "#a9a59c");

interface Ball {
	x: number;
	y: number;
	r: number;
}

// Direction towards the light: up, left and out of the screen.
const LIGHT = { x: -0.5, y: -0.7, z: 0.51 };

/** Brightness (0..1) of the surface of a cluster of spheres at a pixel, or null outside it. */
function ballLight(balls: readonly Ball[], px: number, py: number): number | null {
	let best: number | null = null;
	let bestHeight = -1;
	for (const ball of balls) {
		const dx = px - ball.x;
		const dy = py - ball.y;
		const inside = ball.r * ball.r - dx * dx - dy * dy;
		if (inside < 0) continue;
		const height = Math.sqrt(inside);
		if (height <= bestHeight) continue;
		bestHeight = height;
		best = 0.5 + 0.5 * ((dx / ball.r) * LIGHT.x + (dy / ball.r) * LIGHT.y + (height / ball.r) * LIGHT.z);
	}
	return best;
}

function paintBalls(img: Img, balls: readonly Ball[], colors: Ramp, seed: number, dither = 0.9) {
	img.each((x, y) => {
		const light = ballLight(balls, x, y);
		if (light === null) return null;
		return shade(colors, light * 0.9 + (noise(x, y, 64, seed) - 0.5) * 0.3, x, y, dither);
	});
}

function trunk(img: Img, centre: number, top: number, bottom: number, halfWidth: number, seed: number) {
	for (let y = top; y <= bottom; y++) {
		const flare = Math.max(0, y - (bottom - 6)) * 0.7;
		const half = halfWidth + flare;
		for (let x = Math.round(centre - half); x <= Math.round(centre + half); x++) {
			let light = 0.75 - ((x - (centre - half)) / (half * 2)) * 0.7;
			if (hash(x, Math.floor(y / 5), seed) > 0.7) light -= 0.18;
			if (y < top + 8) light -= 0.3; // shadow of the leaves above
			img.set(x, y, shade(BARK, light, x, y, 0.5));
		}
	}
}

/** A broad-leaved tree (2 x 3 units). */
export function tree(seed: number, autumn = false): Img {
	const img = new Img(64, 96);
	const rand = random(seed);
	const colors = autumn ? AUTUMN : LEAF;
	trunk(img, 32, 56, 94, 4, seed);

	const balls: Ball[] = [
		{ x: 32, y: 36, r: 21 },
		{ x: 32, y: 19, r: 13 },
	];
	for (let i = 0; i < 8; i++) {
		const angle = (i / 8) * Math.PI * 2 + rand() * 0.5;
		balls.push({ x: 32 + Math.cos(angle) * 17, y: 37 + Math.sin(angle) * 15, r: 10 + rand() * 5 });
	}
	paintBalls(img, balls, colors, seed);
	// Small clumps of leaves catch the light or fall into shadow.
	for (let i = 0; i < 70; i++) {
		const x = Math.floor(6 + rand() * 52);
		const y = Math.floor(6 + rand() * 54);
		const light = ballLight(balls, x, y);
		if (light === null || ballLight(balls, x + 2, y) === null) continue;
		const lift = light > 0.45 ? 0.2 : -0.18;
		img.set(x, y, shade(colors, light + lift, x, y, 0.4));
		img.set(x + 1, y - 1, shade(colors, light + lift, x + 1, y - 1, 0.4));
		img.set(x + 2, y, shade(colors, light + lift, x + 2, y, 0.4));
	}
	img.outline(OUTLINE);
	return img;
}

/** A conifer (2 x 3.5 units). */
export function pine(seed: number): Img {
	const img = new Img(64, 112);
	trunk(img, 32, 92, 110, 3, seed);
	for (let tier = 4; tier >= 0; tier--) {
		const top = 4 + tier * 15;
		const height = 38;
		const halfBase = 11 + tier * 4.5;
		for (let y = top; y < top + height; y++) {
			const half = ((y - top) / height) * halfBase;
			for (let x = Math.ceil(32 - half); x <= Math.floor(32 + half); x++) {
				// A ragged lower edge.
				const ragged = top + height - 1 - ((x * 7 + tier * 3) % 5 < 2 ? 3 : 0);
				if (y > ragged) continue;
				let light = 0.62 - ((x - 32) / halfBase) * 0.38 + (noise(x, y, 64, seed) - 0.5) * 0.35;
				light -= Math.max(0, 1 - (y - top) / 10) * 0.25; // shadow under the tier above
				img.set(x, y, shade(PINE, light, x, y, 0.9));
			}
		}
	}
	img.outline(OUTLINE);
	return img;
}

export function bush(seed: number): Img {
	const img = new Img(40, 28);
	const rand = random(seed);
	const balls: Ball[] = [{ x: 20, y: 17, r: 11 }];
	for (let i = 0; i < 5; i++) balls.push({ x: 8 + i * 6 + rand() * 2, y: 17 + rand() * 4, r: 6 + rand() * 3 });
	paintBalls(img, balls, LEAF, seed);
	for (let y = 27; y < 28; y++) for (let x = 0; x < 40; x++) img.clear(x, y);
	img.outline(OUTLINE);
	return img;
}

export function rock(seed: number): Img {
	const img = new Img(36, 26);
	const rand = random(seed);
	const balls: Ball[] = [
		{ x: 15, y: 16, r: 10 },
		{ x: 24, y: 18, r: 7 + rand() * 2 },
		{ x: 9, y: 19, r: 5 + rand() * 2 },
	];
	paintBalls(img, balls, BOULDER, seed, 0.35);
	for (let y = 24; y < 26; y++) for (let x = 0; x < 36; x++) img.clear(x, y);
	img.outline(OUTLINE);
	return img;
}

export function flowers(seed: number, petal: string): Img {
	const img = new Img(16, 16);
	const rand = random(seed);
	const stem = hex("#2f6b2f");
	for (const x of [3, 7, 11]) {
		const height = 5 + Math.floor(rand() * 5);
		for (let k = 0; k < height; k++) img.set(x + (k > 3 ? 1 : 0), 15 - k, stem);
		const top = 15 - height;
		const cx = x + (height > 4 ? 1 : 0);
		for (const [dx, dy] of [
			[0, -1],
			[-1, 0],
			[1, 0],
			[0, 1],
		] as const)
			img.set(cx + dx, top + dy, hex(petal));
		img.set(cx, top, hex("#f2c53d"));
		img.set(x - 1, 13, hex("#3f8a3a"));
	}
	return img;
}

export function tuft(seed: number): Img {
	const img = new Img(16, 12);
	const rand = random(seed);
	const blades = ramp("#2c5a2b", "#3b7433", "#63a444", "#86c257");
	for (let x = 1; x < 15; x += 2) {
		const height = 3 + Math.floor(rand() * 8 * (1 - Math.abs(x - 8) / 9));
		const lean = x < 8 ? -1 : 1;
		for (let k = 0; k < height; k++) {
			img.set(x + (k > height * 0.6 ? lean : 0), 11 - k, at(blades, k < 2 ? 0 : k > height - 2 ? 3 : 2));
		}
	}
	return img;
}

const DRY = ramp("#4a4022", "#655a2d", "#82753a", "#a0914b", "#bfae66");
const THORN = ramp("#1f2617", "#33391f", "#4b4b28", "#5f5a34");

/** A clump of tall, dry weeds, wide enough to close off a tile of the wasteland. */
export function weeds(seed: number): Img {
	const img = new Img(36, 26);
	const rand = random(seed);
	for (let blade = 0; blade < 34; blade++) {
		const foot = 3 + rand() * 30;
		const height = 9 + rand() * 15 * (1 - Math.abs(foot - 18) / 26);
		const lean = (rand() - 0.5) * 9;
		const tone = 1 + Math.floor(rand() * 3);
		for (let k = 0; k < height; k++) {
			const bend = lean * (k / height) ** 2;
			img.set(foot + bend, 25 - k, at(DRY, k < 3 ? 0 : tone + (k > height - 3 ? 1 : 0)));
		}
	}
	return img;
}

/** Thorny runners arching over each other. */
export function bramble(seed: number): Img {
	const img = new Img(40, 24);
	const rand = random(seed);
	for (let runner = 0; runner < 11; runner++) {
		const start = 1 + rand() * 22;
		const span = 12 + rand() * 14;
		const height = 9 + rand() * 12;
		const tone = 1 + Math.floor(rand() * 3);
		for (let step = 0; step <= 40; step++) {
			const x = start + (span * step) / 40;
			const y = 23 - Math.sin((Math.PI * step) / 40) * height;
			img.set(x, y, at(THORN, tone));
			img.set(x, y + 1, at(THORN, 0));
			if (step % 7 === 3) img.set(x + 1, y - 1, at(DRY, 3));
			if (step % 6 === 0) {
				img.set(x - 1, y - 1, at(LEAF, 1 + (runner % 3)));
				img.set(x, y - 1, at(LEAF, 2 + (runner % 2)));
			}
		}
	}
	return img;
}

/** Grass that was cut a while ago: greener than the dry weeds where it was green. */
const HAY = ramp("#4f4a22", "#736a2f", "#958a3e", "#b5a852", "#cfc36c", "#e2d88c");
/** The same once it has begun to rot down. */
const MUCK = ramp("#2a1c12", "#3d2a1a", "#513a24", "#674b2f", "#7d5f3c", "#96784e");

/** The makeshift yard for cut grass. */
export function yard(seed: number, fill: number): Img {
	return heap(seed, fill, HAY, HAY);
}

/** The compost: brown all the way down, with the last of the grass still dry on top. */
export function compost(seed: number, fill: number): Img {
	return heap(seed, fill, MUCK, [...MUCK.slice(2, 5), ...HAY.slice(1, 4)]);
}

/**
 * A heap in front of a hurdle woven from twigs (1.4 x 1.2 units). `fill`: how high it is, from 0
 * (a few stalks on the ground) to 1. `stalks`: the colours of what lies on it.
 */
function heap(seed: number, fill: number, body: Ramp, stalks: Ramp): Img {
	const img = new Img(46, 38);
	const rand = random(seed);
	// The hurdle: twigs woven in and out between upright stakes.
	const stakes = [3, 13, 23, 33, 42];
	for (let y = 9; y < 32; y++) {
		for (let x = 2; x < 44; x++) {
			const row = Math.floor((y - 9) / 2);
			const section = Math.floor((x - 3) / 10);
			const inFront = (row + section) % 2 === 0;
			const light = (inFront ? 0.72 : 0.42) - (y % 2) * 0.22 - hash(Math.floor(x / 4), row, seed) * 0.2;
			img.set(x, y, shade(BARK, light, x, y, 0.5));
		}
	}
	for (const [index, x] of stakes.entries()) {
		const top = 5 + (index % 2) * 2;
		for (let y = top; y < 34; y++) {
			img.set(x, y, at(BARK, 4));
			img.set(x + 1, y, at(BARK, 2));
		}
	}
	img.outline(OUTLINE);
	// The heap: stalks lying every which way over a rounded hill, lit from the upper left.
	const height = 3 + fill * 30;
	const half = 12 + fill * 10;
	const top = (x: number) => 37 - height * Math.sqrt(Math.max(0, 1 - ((x - 23) / half) ** 2));
	if (fill > 0) {
		img.each((x, y) => {
			if (Math.abs(x - 23) >= half || y < top(x) || y > 37) return null;
			const up = (y - top(x)) / height;
			const light = 0.72 - up * 0.45 - ((x - 23) / half) * 0.22 + (noise(x * 2, y, 64, seed) - 0.5) * 0.5;
			return shade(body, light, x, y, 0.8);
		});
	}
	for (let stalk = 0; stalk < 14 + fill * 60; stalk++) {
		const x = 23 + (rand() * 2 - 1) * (half - 2);
		const y = top(x) + rand() * (37 - top(x));
		const length = 3 + rand() * 5;
		const slope = (rand() - 0.5) * 1.1;
		const tone = 2 + Math.floor(rand() * 4);
		for (let k = 0; k < length; k++) img.set(x + k - length / 2, y + slope * k, at(stalks, tone));
	}
	return img;
}

/** The stump of a tree that was felled years ago. */
export function stump(seed: number): Img {
	const img = new Img(28, 22);
	trunk(img, 14, 6, 20, 7, seed);
	for (let y = -4; y <= 4; y++) {
		for (let x = -8; x <= 8; x++) {
			const ring = (x / 8) ** 2 + (y / 4) ** 2;
			if (ring > 1) continue;
			const dark = ring > 0.82 || (ring > 0.3 && ring < 0.45) || ring < 0.04;
			img.set(14 + x, 6 + y, at(DRY, dark ? 1 : x < 0 ? 4 : 3));
		}
	}
	img.outline(OUTLINE);
	return img;
}

/** A tree that has died: bare branches, no leaves (1.5 x 2.3 units). */
export function deadTree(seed: number): Img {
	const img = new Img(48, 74);
	const rand = random(seed);
	trunk(img, 24, 30, 72, 3, seed);
	const branch = (x: number, y: number, angle: number, length: number, thickness: number) => {
		for (let step = 0; step < length; step++) {
			const px = x + Math.cos(angle) * step;
			const py = y - Math.sin(angle) * step;
			const half = (thickness * (1 - step / length)) / 2;
			for (let k = -half; k <= half; k++) img.set(px + k, py, at(BARK, k < 0 ? 3 : 1));
			img.set(px, py, at(BARK, 2));
		}
		if (length < 8) return;
		const tipX = x + Math.cos(angle) * length * 0.7;
		const tipY = y - Math.sin(angle) * length * 0.7;
		for (const side of [-1, 1]) {
			branch(tipX, tipY, angle + side * (0.4 + rand() * 0.4), length * 0.55, thickness * 0.55);
		}
	};
	branch(24, 40, 1.57, 26, 6);
	branch(23, 46, 2.4, 20, 4);
	branch(25, 42, 0.8, 21, 4);
	img.outline(OUTLINE);
	return img;
}

/** A street lamp (0.5 x 2.5 units), with a mask of the glass for its night-time glow. */
export function lamp(): { image: Img; glow: Img } {
	const image = new Img(16, 80);
	const glow = new Img(16, 80);
	glow.rect(0, 0, 16, 80, [0, 0, 0]);
	for (let y = 16; y < 80; y++) {
		const half = y > 74 ? 4 : y > 70 ? 2 : y === 40 || y === 41 ? 2 : 1;
		for (let x = 8 - half; x < 8 + half; x++) image.set(x, y, at(IRON, x < 8 ? 3 : x === 8 ? 2 : 1));
	}
	for (let y = 5; y <= 13; y++) {
		for (let x = 4; x <= 11; x++) {
			const frame = x === 4 || x === 11 || y === 5 || y === 13;
			image.set(x, y, frame ? at(IRON, 1) : Math.abs(x - 7.5) < 2 && y > 7 ? hex("#fff2bd") : hex("#f3bd5a"));
			if (!frame) glow.set(x, y, [255, 255, 255]);
		}
	}
	for (let x = 3; x <= 12; x++) image.set(x, 4, at(IRON, 2));
	for (let x = 5; x <= 10; x++) image.set(x, 3, at(IRON, 3));
	for (let x = 7; x <= 8; x++) for (let y = 0; y <= 2; y++) image.set(x, y, at(IRON, 2));
	for (let x = 5; x <= 10; x++) for (let y = 14; y <= 15; y++) image.set(x, y, at(IRON, 1));
	return { image, glow };
}

export function barrel(seed: number): Img {
	const img = new Img(24, 30);
	for (let y = 1; y < 29; y++) {
		const bulge = Math.round(Math.sin(((y - 1) / 27) * Math.PI) * 2);
		for (let x = 4 - bulge; x < 20 + bulge; x++) {
			let light = 0.85 - (Math.abs(x - 9) / 13) * 0.8;
			if ((x + 1) % 4 === 0) light -= 0.22;
			if (hash(x, Math.floor(y / 4), seed) > 0.8) light -= 0.1;
			const hoop = (y >= 6 && y <= 7) || (y >= 21 && y <= 22);
			img.set(x, y, hoop ? at(IRON, light > 0.55 ? 3 : light > 0.3 ? 2 : 1) : shade(TIMBER, light, x, y, 0.5));
		}
	}
	for (let x = 5; x < 19; x++) {
		img.set(x, 1, at(TIMBER, 4));
		img.set(x, 2, at(TIMBER, x % 4 === 3 ? 2 : 3));
	}
	img.outline(OUTLINE);
	return img;
}

export function crate(seed: number): Img {
	const img = new Img(24, 24);
	for (let y = 1; y < 23; y++) {
		for (let x = 1; x < 23; x++) {
			const border = x < 4 || x > 19 || y < 4 || y > 19;
			const brace = Math.abs(x - y) < 2;
			let light = border || brace ? 0.7 : 0.45;
			if (!border && !brace && (y - 4) % 5 === 4) light = 0.15;
			if (x === 22 || y === 22 || (border && (x === 19 + 1 || y === 19 + 1))) light -= 0.25;
			if (hash(Math.floor(x / 3), y, seed) > 0.82) light -= 0.12;
			img.set(x, y, shade(TIMBER, light, x, y, 0.5));
		}
	}
	img.outline(OUTLINE);
	return img;
}

/** A stone well with a little tiled roof (1.5 x 2 units). */
export function well(seed: number): Img {
	const img = new Img(48, 64);
	// Posts and crossbar behind the roof.
	for (const x of [9, 36]) {
		for (let y = 14; y < 40; y++) for (let k = 0; k < 3; k++) img.set(x + k, y, at(TIMBER, 3 - k));
	}
	for (let x = 9; x < 39; x++) {
		img.set(x, 20, at(TIMBER, 3));
		img.set(x, 21, at(TIMBER, 1));
	}
	for (let y = 22; y < 34; y++) img.set(24, y, hex("#b9a37a"));
	img.rect(22, 33, 5, 5, at(TIMBER, 2));
	img.rect(22, 33, 5, 1, at(IRON, 3));
	// Roof.
	for (let y = 0; y < 15; y++) {
		const half = 6 + y * 1.3;
		for (let x = Math.round(24 - half); x <= Math.round(24 + half); x++) {
			let light = 0.62 - ((x - 24) / 24) * 0.3;
			if (y % 4 === 3) light -= 0.3;
			if ((x + Math.floor(y / 4) * 3) % 6 === 0) light -= 0.15;
			img.set(x, y, shade(TERRACOTTA, light, x, y, 0.5));
		}
	}
	// Stone ring: a masonry band bent round a cylinder, with a dark opening on top.
	const band = new Img(48, 22);
	masonry(band, { rows: [7, 7, 8], minWidth: 6, maxWidth: 10, colors: COBBLE, seed });
	for (let y = 0; y < 22; y++) {
		for (let x = 5; x < 43; x++) {
			const curve = Math.round(Math.sqrt(Math.max(0, 1 - ((x - 23.5) / 19) ** 2)) * 4);
			const [r, g, b] = band.color(x, y);
			const dim = 1 - (Math.abs(x - 17) / 26) * 0.55;
			img.set(x, 38 + y + curve, [r * dim, g * dim, b * dim]);
		}
	}
	for (let y = -5; y <= 5; y++) {
		for (let x = -19; x <= 19; x++) {
			const d = (x / 19) ** 2 + (y / 5) ** 2;
			if (d > 1) continue;
			img.set(24 + x, 40 + y, d > 0.62 ? shade(COBBLE, 0.8 - (x + 19) / 76, x, y, 0.5) : hex("#16222e"));
		}
	}
	img.outline(OUTLINE);
	return img;
}

/** The ring of stones and the logs under the campfire flame. */
export function campfireBase(seed: number): Img {
	const img = new Img(32, 14);
	const rand = random(seed);
	for (let x = 6; x < 26; x++) {
		const y = 7 + Math.round(Math.sin(x * 0.5) * 1.2);
		img.set(x, y, at(BARK, 3));
		img.set(x, y + 1, at(BARK, 1));
		img.set(31 - x, y - 2, at(BARK, 2));
		img.set(31 - x, y - 1, at(BARK, 0));
	}
	for (let i = 0; i < 7; i++) img.set(11 + rand() * 10, 5 + rand() * 4, hex("#f79a2c"));
	const stones: Ball[] = [];
	for (let i = 0; i < 7; i++) stones.push({ x: 3 + i * 4.3, y: 10 + Math.sin(i * 1.05) * -1.5 + (i % 2), r: 2.6 });
	paintBalls(img, stones, BOULDER, seed, 0.3);
	img.outline(OUTLINE);
	return img;
}

export const FLAME_FRAMES = 6;

/** Six frames of a flickering flame, side by side (each 0.5 x 0.75 units). */
export function flame(seed: number): Img {
	const width = 16;
	const height = 24;
	const img = new Img(width * FLAME_FRAMES, height);
	const colors = [hex("#d9541e"), hex("#f79a2c"), hex("#ffd257"), hex("#fff3b8")];
	for (let frame = 0; frame < FLAME_FRAMES; frame++) {
		for (let y = 0; y < height; y++) {
			const rise = (height - 1 - y) / (height - 1);
			for (let x = 0; x < width; x++) {
				const sway = Math.sin(rise * 5 + frame * ((Math.PI * 2) / FLAME_FRAMES)) * 0.22 * rise;
				const across = Math.abs((x - 7.5) / 7 - sway) / Math.max(0.08, (1 - rise) ** 0.75);
				const flicker = noise(x * 3, y * 3 + frame * 11, 64, seed + frame) - 0.5;
				const heat = 1 - across - rise * 0.3 + flicker * 0.45;
				if (heat < 0.18) continue;
				img.set(frame * width + x, y, at(colors, heat > 0.8 ? 3 : heat > 0.58 ? 2 : heat > 0.36 ? 1 : 0));
			}
		}
	}
	return img;
}

/** A soft slanted beam of light, white with a see-through falloff. */
export function lightRay(): Img {
	const img = new Img(64, 128);
	for (let y = 0; y < 128; y++) {
		for (let x = 0; x < 64; x++) {
			const centre = 14 + y * 0.28;
			const across = Math.max(0, 1 - Math.abs(x - centre) / 15);
			const along = Math.sin((Math.PI * y) / 127) ** 0.6;
			img.set(x, y, [255, 255, 255], Math.round(255 * across ** 1.6 * along));
		}
	}
	return img;
}
