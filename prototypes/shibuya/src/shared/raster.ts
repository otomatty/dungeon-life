import type { Vec3 } from "./geo.ts";
import type { Rectangle } from "./pack.ts";

type Point = readonly [number, number];

export interface RasterTriangle {
	points: readonly [Point, Point, Point];
	uv: readonly [Point, Point, Point];
	sample: (u: number, v: number) => Vec3;
}

export interface RasterBounds {
	minU: number;
	maxU: number;
	minV: number;
	maxV: number;
}

export const RASTER_PADDING = 1;

export function rasterSize(bounds: RasterBounds, pixelsPerMeter: number): Rectangle {
	return {
		width: Math.max(1, Math.ceil((bounds.maxU - bounds.minU) * pixelsPerMeter)) + 2 * RASTER_PADDING,
		height: Math.max(1, Math.ceil((bounds.maxV - bounds.minV) * pixelsPerMeter)) + 2 * RASTER_PADDING,
	};
}

function prepareTriangle({ points: [a, b, c], uv: [ta, tb, tc], sample }: RasterTriangle) {
	const abx = b[0] - a[0];
	const aby = b[1] - a[1];
	const acx = c[0] - a[0];
	const acy = c[1] - a[1];
	const det = abx * acy - aby * acx;
	if (det === 0) return null;
	return {
		left: Math.ceil(Math.min(a[0], b[0], c[0]) - 0.5),
		right: Math.floor(Math.max(a[0], b[0], c[0]) - 0.5),
		top: Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5),
		bottom: Math.floor(Math.max(a[1], b[1], c[1]) - 0.5),
		color(x: number, y: number): Vec3 | undefined {
			const dx = x - a[0];
			const dy = y - a[1];
			const wb = (dx * acy - dy * acx) / det;
			const wc = (abx * dy - aby * dx) / det;
			const wa = 1 - wb - wc;
			if (Math.min(wa, wb, wc) < -1e-9) return undefined;
			return sample(wa * ta[0] + wb * tb[0] + wc * tc[0], wa * ta[1] + wb * tb[1] + wc * tc[1]);
		},
	};
}

function fillHoles(pixels: Uint8Array, painted: Uint8Array, width: number, height: number): void {
	// Find each row's closest source, preferring the leftmost source on a tie.
	const nearest = new Int32Array(painted.length).fill(-1);
	for (let row = 0; row < painted.length; row += width) {
		let left = -1;
		for (let i = row; i < row + width; i++) {
			if (painted[i]) left = i;
			nearest[i] = left;
		}
		let right = -1;
		for (let i = row + width - 1; i >= row; i--) {
			if (painted[i]) right = i;
			const previous = nearest[i] ?? -1;
			if (right >= 0 && (previous < 0 || right - i < i - previous)) nearest[i] = right;
		}
	}

	// Each source row contributes a parabola of squared distances down this column.
	// Keep its first winning row on the lower envelope, preferring earlier rows on ties.
	const sources: { y: number; offset: number; start: number; horizontal: number }[] = [];
	for (let x = 0; x < width; x++) {
		sources.length = 0;
		for (let y = 0; y < height; y++) {
			const index = y * width + x;
			const offset = nearest[index] ?? -1;
			if (offset < 0) continue;
			const horizontal = (index - offset) ** 2;
			let start = 0;
			for (let previous = sources.at(-1); previous; previous = sources.at(-1)) {
				const crossing =
					(horizontal - previous.horizontal + (y - previous.y) * (y + previous.y)) / (2 * (y - previous.y));
				start = Math.floor(crossing) + 1;
				if (start > previous.start) break;
				sources.pop();
				start = 0;
			}
			if (start < height) sources.push({ y, offset, start, horizontal });
		}
		let source = 0;
		for (let y = 0; y < height; y++) {
			if (sources[source + 1]?.start === y) source++;
			const index = y * width + x;
			const offset = sources[source]?.offset;
			if (!painted[index] && offset !== undefined) pixels.copyWithin(index * 3, offset * 3, offset * 3 + 3);
		}
	}
}

export function rasterize(
	bounds: RasterBounds,
	pixelsPerMeter: number,
	triangles: readonly RasterTriangle[],
	fallback: Vec3,
): Uint8Array {
	const size = rasterSize(bounds, pixelsPerMeter);
	const width = size.width - 2 * RASTER_PADDING;
	const height = size.height - 2 * RASTER_PADDING;
	const project = ([u, v]: Point): Point => [
		((u - bounds.minU) * width) / (bounds.maxU - bounds.minU || 1),
		((bounds.maxV - v) * height) / (bounds.maxV - bounds.minV || 1),
	];
	const projected = triangles
		.map(({ points: [a, b, c], ...triangle }) =>
			prepareTriangle({ ...triangle, points: [project(a), project(b), project(c)] }),
		)
		.filter((triangle) => triangle !== null);
	const pixels = new Uint8Array(width * height * 3);
	const painted = new Uint8Array(width * height);
	let count = 0;
	for (const triangle of projected) {
		for (let y = Math.max(0, triangle.top); y <= Math.min(height - 1, triangle.bottom); y++) {
			for (let x = Math.max(0, triangle.left); x <= Math.min(width - 1, triangle.right); x++) {
				const index = y * width + x;
				if (painted[index]) continue;
				const center = triangle.color(x + 0.5, y + 0.5);
				if (!center) continue;
				let [r, g, b] = center;
				let samples = 1;
				for (const dy of [-1 / 3, 0, 1 / 3]) {
					for (const dx of [-1 / 3, 0, 1 / 3]) {
						if (dx === 0 && dy === 0) continue;
						const sx = x + 0.5 + dx;
						const sy = y + 0.5 + dy;
						let color = triangle.color(sx, sy);
						for (const other of projected) {
							if (color) break;
							if (other !== triangle) color = other.color(sx, sy);
						}
						if (!color) continue;
						r += color[0];
						g += color[1];
						b += color[2];
						samples++;
					}
				}
				pixels.set([Math.round(r / samples), Math.round(g / samples), Math.round(b / samples)], index * 3);
				painted[index] = 1;
				count++;
			}
		}
	}
	if (count === 0) {
		// A subpixel face may have no covered centers. Its centroid still provides a source color.
		const first = triangles[0];
		let color = fallback;
		if (first !== undefined) {
			const [a, b, c] = first.uv;
			color = first.sample((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3);
		}
		for (let i = 0; i < pixels.length; i += 3) pixels.set(color, i);
	} else if (count < painted.length) {
		fillHoles(pixels, painted, width, height);
	}
	const padded = new Uint8Array(size.width * size.height * 3);
	for (let y = 0; y < size.height; y++) {
		const row = Math.max(0, Math.min(height - 1, y - RASTER_PADDING)) * width * 3;
		const start = y * size.width * 3;
		padded.set(pixels.subarray(row, row + 3), start);
		padded.set(pixels.subarray(row, row + width * 3), start + 3);
		padded.set(pixels.subarray(row + (width - 1) * 3, row + width * 3), start + (size.width - 1) * 3);
	}
	return padded;
}
