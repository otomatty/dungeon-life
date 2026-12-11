import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { enuFrame, fromEcef, toEcef } from "../../prototypes/shibuya/src/shared/geo.ts";
import type { Vec3 } from "../../prototypes/shibuya/src/shared/geo.ts";

export const CENTER = { latitude: 35.6595, longitude: 139.7005, height: 0 };
export const RADIUS = 150;
export const TOKYO_CACHE_DIR = process.env["TOKYO_CACHE_DIR"] ?? ".cache/tokyo";
export const DATASETS = {
	bldg_lod2:
		"https://assets.cms.plateau.reearth.io/assets/16/b016d3-42ef-4428-ad99-d229310b39fd/13113_shibuya-ku_pref_2025_citygml_1_op_bldg_3dtiles_13113_shibuya-ku_lod2/",
	tran_lod3:
		"https://assets.cms.plateau.reearth.io/assets/ba/3b3ca7-270b-4fd9-b355-27b1ea7d7df5/13113_shibuya-ku_pref_2025_citygml_1_op_tran_3dtiles_lod3/",
	frn_lod3:
		"https://assets.cms.plateau.reearth.io/assets/ec/00bf52-fdbf-4c0c-8ed8-3a9e1f5ea146/13113_shibuya-ku_pref_2025_citygml_1_op_frn_3dtiles_lod3/",
};

export function object(value: unknown): Record<string, unknown> {
	if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Expected JSON object");
	return Object.fromEntries(Object.entries(value));
}

export function array(value: unknown): unknown[] {
	if (!Array.isArray(value)) throw new Error("Expected JSON array");
	return value;
}

export function number(value: unknown): number {
	if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("Expected finite number");
	return value;
}

export function index(value: unknown): number {
	const result = number(value);
	if (!Number.isSafeInteger(result) || result < 0) throw new Error("Expected nonnegative integer");
	return result;
}

async function cached(dataset: keyof typeof DATASETS, path: string): Promise<Uint8Array> {
	if (path !== "tileset.json" && !/^data\/data\d+\.b3dm$/u.test(path)) throw new Error(`Invalid tile URI: ${path}`);
	const filename = join(TOKYO_CACHE_DIR, dataset, path);
	try {
		return await readFile(filename);
	} catch (error) {
		if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
	}
	const url = new URL(path, DATASETS[dataset]);
	const response = await fetch(url);
	if (!response.ok) throw new Error(`Could not download ${url.href}: ${response.status}`);
	const bytes = new Uint8Array(await response.arrayBuffer());
	await mkdir(dirname(filename), { recursive: true });
	await writeFile(filename, bytes);
	return bytes;
}

function chunkRegion() {
	const { direction } = enuFrame(CENTER);
	const x = direction([1, 0, 0]);
	const y = direction([0, 1, 0]);
	const z = direction([0, 0, 1]);
	const center = toEcef(CENTER);
	const corners = [-RADIUS, RADIUS].flatMap((east) =>
		[-RADIUS, RADIUS].map((north) => {
			const ecef: Vec3 = [
				center[0] + east * x[0] + north * x[1],
				center[1] + east * y[0] + north * y[1],
				center[2] + east * z[0] + north * z[1],
			];
			return fromEcef(ecef);
		}),
	);
	const longitude = corners.map((corner) => (corner.longitude * Math.PI) / 180);
	const latitude = corners.map((corner) => (corner.latitude * Math.PI) / 180);
	return {
		west: Math.min(...longitude),
		east: Math.max(...longitude),
		south: Math.min(...latitude),
		north: Math.max(...latitude),
	};
}

export async function* tiles(dataset: keyof typeof DATASETS): AsyncGenerator<Uint8Array> {
	const json: unknown = JSON.parse(new TextDecoder().decode(await cached(dataset, "tileset.json")));
	const { west, south, east, north } = chunkRegion();
	function overlaps(volume: unknown): boolean {
		const [w, s, e, n] = array(object(volume)["region"]).map((coordinate) => number(coordinate));
		if (w === undefined || s === undefined || e === undefined || n === undefined)
			throw new Error("Invalid tile region");
		return w <= east && e >= west && s <= north && n >= south;
	}
	function* walk(value: unknown): Generator<string> {
		const node = object(value);
		if (!overlaps(node["boundingVolume"])) return;
		const children = array(node["children"] ?? []);
		if (children.length > 0) {
			for (const child of children) yield* walk(child);
		} else if (node["content"] !== undefined) {
			const content = object(node["content"]);
			if (content["boundingVolume"] !== undefined && !overlaps(content["boundingVolume"])) return;
			const uri = content["uri"];
			if (typeof uri !== "string") throw new Error("Missing tile URI");
			yield uri;
		}
	}
	for (const uri of walk(object(json)["root"])) yield cached(dataset, uri);
}
