// A tiny pixel-art toolkit: an RGBA image, colour ramps with ordered dithering, tileable
// noise, and a PNG writer. Everything the art generator draws goes through this file.

import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

export type Rgb = readonly [number, number, number];

export function hex(value: string): Rgb {
	const n = Number.parseInt(value.slice(1), 16);
	return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

/** A colour ramp, ordered from darkest to lightest. */
export type Ramp = readonly Rgb[];

export function ramp(...colors: string[]): Ramp {
	return colors.map((color) => hex(color));
}

export function clampedAt<T>(items: readonly T[], index: number): T {
	const value = items[Math.min(items.length - 1, Math.max(0, index))];
	if (value === undefined) throw new Error(`色の配列に位置 ${index} の要素がありません。`);
	return value;
}

/** Deterministic random numbers (mulberry32): the same seed always gives the same art. */
export function random(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Stable pseudo-random value in 0..1 for an integer grid point. */
export function hash(x: number, y: number, seed: number): number {
	let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647);
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const mod = (value: number, size: number) => ((value % size) + size) % size;

/** Smooth noise that repeats every `period` pixels, built on a lattice of `cells` x `cells` points. */
function valueNoise(x: number, y: number, period: number, cells: number, seed: number): number {
	const fx = (mod(x, period) / period) * cells;
	const fy = (mod(y, period) / period) * cells;
	const x0 = Math.floor(fx);
	const y0 = Math.floor(fy);
	const tx = fx - x0;
	const ty = fy - y0;
	const sx = tx * tx * (3 - 2 * tx);
	const sy = ty * ty * (3 - 2 * ty);
	const at = (ix: number, iy: number) => hash(mod(ix, cells), mod(iy, cells), seed);
	const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
	const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
	return top + (bottom - top) * sy;
}

/** Layered noise in 0..1 that tiles seamlessly every `period` pixels. */
export function noise(x: number, y: number, period: number, seed: number): number {
	return (
		valueNoise(x, y, period, 3, seed) * 0.5 +
		valueNoise(x, y, period, 6, seed + 1) * 0.3 +
		valueNoise(x, y, period, 12, seed + 2) * 0.2
	);
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/**
 * Picks a colour from a ramp for a brightness of 0..1. Between two steps of the ramp the
 * pixels are mixed in an ordered pattern (dithering), the classic pixel-art way to shade.
 */
export function shade(colors: Ramp, brightness: number, x: number, y: number, dither = 1): Rgb {
	const threshold = ((BAYER[(mod(y, 4) << 2) | mod(x, 4)] ?? 0) + 0.5) / 16 - 0.5;
	const position = brightness * (colors.length - 1) + threshold * dither;
	const index = Math.min(colors.length - 1, Math.max(0, Math.round(position)));
	return colors[index] ?? [255, 0, 255];
}

export function mix(a: Rgb, b: Rgb, t: number): Rgb {
	return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export class Img {
	readonly data: Uint8ClampedArray;

	constructor(
		readonly width: number,
		readonly height: number,
	) {
		this.data = new Uint8ClampedArray(width * height * 4);
	}

	set(x: number, y: number, color: Rgb, alpha = 255) {
		x = Math.floor(x);
		y = Math.floor(y);
		if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
		const offset = (y * this.width + x) * 4;
		this.data[offset] = color[0];
		this.data[offset + 1] = color[1];
		this.data[offset + 2] = color[2];
		this.data[offset + 3] = alpha;
	}

	/** Like set, but coordinates wrap around the edges (for seamless tiles). */
	wrap(x: number, y: number, color: Rgb) {
		this.set(mod(Math.floor(x), this.width), mod(Math.floor(y), this.height), color);
	}

	alpha(x: number, y: number): number {
		if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
		return this.data[(y * this.width + x) * 4 + 3] ?? 0;
	}

	color(x: number, y: number): Rgb {
		const offset = (y * this.width + x) * 4;
		return [this.data[offset] ?? 0, this.data[offset + 1] ?? 0, this.data[offset + 2] ?? 0];
	}

	clear(x: number, y: number) {
		if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
		this.data[(y * this.width + x) * 4 + 3] = 0;
	}

	rect(x: number, y: number, width: number, height: number, color: Rgb) {
		for (let py = y; py < y + height; py++) {
			for (let px = x; px < x + width; px++) this.set(px, py, color);
		}
	}

	/** Calls `paint` for every pixel; return a colour to set it, or null to leave it. */
	each(paint: (x: number, y: number) => Rgb | null) {
		for (let y = 0; y < this.height; y++) {
			for (let x = 0; x < this.width; x++) {
				const color = paint(x, y);
				if (color !== null) this.set(x, y, color);
			}
		}
	}

	/** Copies the opaque pixels of another image onto this one. */
	blit(source: Img, dx: number, dy: number, flipX = false) {
		for (let y = 0; y < source.height; y++) {
			for (let x = 0; x < source.width; x++) {
				if (source.alpha(x, y) === 0) continue;
				this.set(dx + (flipX ? source.width - 1 - x : x), dy + y, source.color(x, y));
			}
		}
	}

	/** Draws a one-pixel outline around everything opaque (not across image edges). */
	outline(color: Rgb) {
		const edge: [number, number][] = [];
		for (let y = 0; y < this.height; y++) {
			for (let x = 0; x < this.width; x++) {
				if (this.alpha(x, y) !== 0) continue;
				if (this.alpha(x - 1, y) || this.alpha(x + 1, y) || this.alpha(x, y - 1) || this.alpha(x, y + 1)) {
					edge.push([x, y]);
				}
			}
		}
		for (const [x, y] of edge) this.set(x, y, color);
	}
}

// --- PNG output ---

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
	let crc = 0xffffffff;
	for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
	return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, body: Uint8Array): Buffer {
	const head = Buffer.alloc(8);
	head.writeUInt32BE(body.length, 0);
	head.write(type, 4, "ascii");
	const tail = Buffer.alloc(4);
	tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
	return Buffer.concat([head, body, tail]);
}

export function writePng(path: string, image: Img) {
	const header = Buffer.alloc(13);
	header.writeUInt32BE(image.width, 0);
	header.writeUInt32BE(image.height, 4);
	header.set([8, 6, 0, 0, 0], 8); // 8 bits per channel, RGBA
	const stride = image.width * 4;
	const raw = Buffer.alloc((stride + 1) * image.height);
	for (let y = 0; y < image.height; y++) {
		raw.set(image.data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
	}
	const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	writeFileSync(
		path,
		Buffer.concat([
			signature,
			chunk("IHDR", header),
			chunk("IDAT", deflateSync(raw, { level: 9 })),
			chunk("IEND", new Uint8Array()),
		]),
	);
}
