// Brings the hand-made asset kit into the game.
//
// The kit's images are pixel art enlarged many times (one art pixel is a block of 8 x 8, 10 x 10,
// 16 x 16 or 32 x 32 image pixels, depending on the sheet). This script shrinks them back to
// their true size, cuts the sheets into single pictures and writes them to src/client/assets/kit,
// laid out the way the game expects.
//
// Usage: bun run import-kit <hd2d_roguelike_complete_kit> [hd2d_ui_and_dungeons_addon] [hd2d_front_pack_03]
//
// Each argument is an unpacked folder. The second is the add-on pack with the textures of three
// more dungeons, the third the pack of townspeople who walk in four directions. Give "-" (or
// nothing) for a pack that is not at hand: the pictures imported from it earlier are then kept.

import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { Img, writePng } from "../art/pixels.ts";

const OUTPUT = join(import.meta.dirname, "../../src/client/assets/kit");

const [kitFolder, ...packFolders] = process.argv.slice(2);
const pack = (index: number) =>
	packFolders[index] === undefined || packFolders[index] === "-" ? undefined : packFolders[index];
const addonFolder = pack(0);
const walkersFolder = pack(1);
if (kitFolder === undefined) {
	console.error(
		"Usage: bun run import-kit <hd2d_roguelike_complete_kit> [hd2d_ui_and_dungeons_addon] [hd2d_front_pack_03]",
	);
	process.exit(1);
}
const SOURCE = join(kitFolder, "assets/all_generated");
/** Pictures that come from the extra packs are named like this, so a run without a pack leaves its pictures alone. */
const ADDON_PREFIXES = ["lava-", "ice-", "temple-"];
const WALKER_PREFIX = "walk-";

/** A sheet shrunk to its true size, with the grid of pictures on it. */
interface Sheet {
	image: Img;
	columns: number;
	rows: number;
}

/** Reads sheet number `id` of the kit and keeps one pixel from the middle of every `scale` x `scale` block. */
function sheet(id: number, scale: number, columns = 1, rows = 1): Promise<Sheet> {
	return shrink(join(SOURCE, `asset_${String(id).padStart(2, "0")}.png`), scale, columns, rows);
}

async function shrink(file: string, scale: number, columns = 1, rows = 1): Promise<Sheet> {
	const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
	const image = new Img(Math.floor(info.width / scale), Math.floor(info.height / scale));
	const middle = Math.floor(scale / 2);
	for (let y = 0; y < image.height; y++) {
		for (let x = 0; x < image.width; x++) {
			const offset = ((y * scale + middle) * info.width + x * scale + middle) * 4;
			// Pixel art has hard edges: a pixel is either there or not.
			if ((data[offset + 3] ?? 0) < 128) continue;
			image.set(x, y, [data[offset] ?? 0, data[offset + 1] ?? 0, data[offset + 2] ?? 0]);
		}
	}
	return { image, columns, rows };
}

interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** The part of a sheet that one cell of its grid covers. */
function cell({ image, columns, rows }: Sheet, column: number, row: number): Box {
	const x = Math.round((column * image.width) / columns);
	const y = Math.round((row * image.height) / rows);
	return {
		x,
		y,
		width: Math.round(((column + 1) * image.width) / columns) - x,
		height: Math.round(((row + 1) * image.height) / rows) - y,
	};
}

function crop(source: Img, box: Box): Img {
	const image = new Img(box.width, box.height);
	for (let y = 0; y < box.height; y++) {
		for (let x = 0; x < box.width; x++) {
			if (source.alpha(box.x + x, box.y + y) > 0) image.set(x, y, source.color(box.x + x, box.y + y));
		}
	}
	return image;
}

/** The smallest box inside `box` that holds every opaque pixel of all the given cells laid on top of each other. */
function sharedBounds(
	source: Img,
	cells: readonly Box[],
): { left: number; top: number; right: number; bottom: number } {
	const bounds = { left: Infinity, top: Infinity, right: -1, bottom: -1 };
	for (const box of cells) {
		for (let y = 0; y < box.height; y++) {
			for (let x = 0; x < box.width; x++) {
				if (source.alpha(box.x + x, box.y + y) === 0) continue;
				bounds.left = Math.min(bounds.left, x);
				bounds.right = Math.max(bounds.right, x);
				bounds.top = Math.min(bounds.top, y);
				bounds.bottom = Math.max(bounds.bottom, y);
			}
		}
	}
	if (bounds.right < 0) throw new Error("Tried to cut out an empty picture");
	return bounds;
}

/** One picture from a sheet, with the empty space around it trimmed away. */
function picture(source: Sheet, column: number, row: number): Img {
	const box = cell(source, column, row);
	const { left, top, right, bottom } = sharedBounds(source.image, [box]);
	return crop(source.image, { x: box.x + left, y: box.y + top, width: right - left + 1, height: bottom - top + 1 });
}

/**
 * The frames of one row of a sheet, side by side. All frames are trimmed by the same amount, so
 * the figure does not jump about when the frames are played.
 */
function strip(source: Sheet, row: number): Img {
	const cells = Array.from({ length: source.columns }, (_unused, column) => cell(source, column, row));
	const { left, top, right, bottom } = sharedBounds(source.image, cells);
	const width = right - left + 1;
	const height = bottom - top + 1;
	const image = new Img(width * cells.length, height);
	cells.forEach((box, index) => {
		image.blit(crop(source.image, { x: box.x + left, y: box.y + top, width, height }), index * width, 0);
	});
	return image;
}

mkdirSync(OUTPUT, { recursive: true });
for (const file of readdirSync(OUTPUT)) {
	const fromAddon = ADDON_PREFIXES.some((prefix) => file.startsWith(prefix));
	const fromWalkers = file.startsWith(WALKER_PREFIX);
	const keep = (fromAddon && addonFolder === undefined) || (fromWalkers && walkersFolder === undefined);
	if (file.endsWith(".png") && !keep) rmSync(join(OUTPUT, file));
}
let written = 0;
function save(name: string, image: Img) {
	writePng(join(OUTPUT, `${name}.png`), image);
	written++;
}

// --- The hero ---
// The kit has one row per direction (front, left, right, back) and one column per walk frame.
// The game wants one column per direction (down, up, left, right) and one row per frame.
const KIT_ROW_FOR_COLUMN = [0, 3, 1, 2];
const knightSheet = await sheet(0, 8, 4, 4);
const knight = new Img(knightSheet.image.width, knightSheet.image.height);
KIT_ROW_FOR_COLUMN.forEach((kitRow, column) => {
	for (let frame = 0; frame < 4; frame++) {
		const from = cell(knightSheet, frame, kitRow);
		const to = cell(knightSheet, column, frame);
		knight.blit(crop(knightSheet.image, from), to.x, to.y);
	}
});
save("knight", knight);

// --- Townspeople ---
// Each row is one person, seen from the front, in four poses. They are written as a walk sheet in
// which every direction shows the same four pictures, so they can be used like the hero's sheet.
const PEOPLE: readonly (readonly [number, readonly string[]])[] = [
	[25, ["chief", "merchant", "farmer", "cook"]],
	[26, ["apothecary", "blacksmith", "clerk", "rancher"]],
	[28, ["fisher", "barkeeper", "shrine-maiden", "peddler"]],
	[29, ["boy", "townswoman", "child", "old-woman"]],
];
for (const [id, names] of PEOPLE) {
	// oxlint-disable-next-line eslint/no-await-in-loop -- シートごとに読み込んで書き出し、次のシートへ進む。
	const people = await sheet(id, 8, 4, 4);
	names.forEach((name, row) => {
		const person = new Img(people.image.width, people.image.height);
		for (let column = 0; column < 4; column++) {
			for (let frame = 0; frame < 4; frame++) {
				const to = cell(people, column, frame);
				person.blit(crop(people.image, cell(people, frame, row)), to.x, to.y);
			}
		}
		save(`person-${name}`, person);
	});
}

// --- Monsters: four frames each (standing, moving, attacking, hurt) ---
const MONSTERS: readonly (readonly [number, readonly string[]])[] = [
	[21, ["slime", "skeleton", "goblin", "bat"]],
	[22, ["archer", "spider", "orc", "ghost"]],
	[23, ["centipede", "mushroom", "boar", "shaman"]],
	[27, ["lava-slime", "mimic", "zombie", "golem"]],
];
for (const [id, names] of MONSTERS) {
	// oxlint-disable-next-line eslint/no-await-in-loop -- シートごとに読み込んで書き出し、次のシートへ進む。
	const monsters = await sheet(id, 8, 4, 4);
	names.forEach((name, row) => {
		save(`mob-${name}`, strip(monsters, row));
	});
}
const bosses = await sheet(12, 10, 2, 1);
save("mob-king-slime", picture(bosses, 0, 0));
save("mob-skeleton-king", picture(bosses, 1, 0));

// --- Objects ---
const props = await sheet(5, 8, 4, 4);
[[], [], ["chest", "chest-open", "barrel", "crate"], ["campfire", "torch", "stairs", "well"]].forEach((names, row) => {
	names.forEach((name, column) => {
		save(name, picture(props, column, row));
	});
});

// These are drawn coarser than the rest (one art pixel is 16 image pixels).
const places = await sheet(13, 16, 3, 3);
[
	["entrance", "gate", "signpost"],
	["notice-board", "street-lamp", "fountain"],
	["altar", "anvil", "stall"],
].forEach((names, row) => {
	names.forEach((name, column) => {
		save(name, picture(places, column, row));
	});
});

// --- Icons and effects ---
const items = await sheet(30, 8, 6, 5);
save("icon-potion", picture(items, 0, 2));
save("icon-recall", picture(items, 3, 2));
save("icon-torch", picture(items, 0, 3));
save("icon-gold", picture(items, 0, 4));
save("icon-bag", picture(items, 5, 4));
save("icon-bread", picture(await sheet(31, 8, 6, 5), 3, 4));
const effects = await sheet(17, 8, 4, 4);
save("fx-slash", strip(effects, 0));
save("fx-heal", strip(effects, 3));

// --- Ground and wall textures (one art pixel is 32 image pixels; each is 64 x 64 and repeats) ---
const TEXTURES: readonly (readonly [number, string])[] = [
	[1, "road"],
	[32, "grass"],
	[33, "dirt"],
	[34, "cobble"],
	[35, "water"],
	[38, "rock"],
	[40, "crypt-floor"],
	[41, "crypt-wall"],
	[42, "crypt-dark"],
	[43, "moss-floor"],
	[44, "moss-wall"],
	[45, "moss-dark"],
];
for (const [id, name] of TEXTURES) {
	// oxlint-disable-next-line eslint/no-await-in-loop -- 画像を順に書き出し、失敗した時点で止める。
	save(name, (await sheet(id, 32)).image);
}

// --- The add-on pack: floor, wall and wall-top textures of three more dungeons, in that order ---
if (addonFolder !== undefined) {
	const names = ["lava", "ice", "temple"].flatMap((dungeon) =>
		["floor", "wall", "dark"].map((part) => `${dungeon}-${part}`),
	);
	for (const [index, name] of names.entries()) {
		const file = join(addonFolder, "dungeons_addon", `dungeon_tile_${String(index + 1).padStart(2, "0")}.png`);
		// oxlint-disable-next-line eslint/no-await-in-loop -- 画像を順に書き出し、失敗した時点で止める。
		save(name, (await shrink(file, 32)).image);
	}
}

// --- The pack of townspeople who walk in four directions ---
// These sheets are painted at full size instead of being enlarged pixel art, so each pixel of
// the result is the average of a block of 8 x 8, not one picked pixel.
async function soften(file: string, scale: number): Promise<Img> {
	const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
	const image = new Img(Math.floor(info.width / scale), Math.floor(info.height / scale));
	for (let y = 0; y < image.height; y++) {
		for (let x = 0; x < image.width; x++) {
			const sum = [0, 0, 0];
			let opaque = 0;
			for (let dy = 0; dy < scale; dy++) {
				for (let dx = 0; dx < scale; dx++) {
					const offset = ((y * scale + dy) * info.width + x * scale + dx) * 4;
					if ((data[offset + 3] ?? 0) < 128) continue;
					opaque++;
					for (let channel = 0; channel < 3; channel++)
						sum[channel] = (sum[channel] ?? 0) + (data[offset + channel] ?? 0);
				}
			}
			// A pixel is there when at least half of its block is.
			if (opaque * 2 < scale * scale) continue;
			image.set(x, y, [
				Math.round((sum[0] ?? 0) / opaque),
				Math.round((sum[1] ?? 0) / opaque),
				Math.round((sum[2] ?? 0) / opaque),
			]);
		}
	}
	return image;
}

if (walkersFolder !== undefined) {
	const WALKERS: readonly (readonly [string, string])[] = [
		["villagers_4dir/villager_fisherman_walk_4x4", "fisher"],
		["villagers_4dir/villager_tavern_innkeeper_walk_4x4", "innkeeper"],
		["villagers_4dir/villager_shrine_maiden_walk_4x4", "shrine-maiden"],
		["villagers_4dir/villager_traveling_peddler_walk_4x4", "peddler"],
		["townsfolk_4dir/townsfolk_young_man_walk_4x4", "young-man"],
		["townsfolk_4dir/townsfolk_young_woman_walk_4x4", "young-woman"],
		["townsfolk_4dir/townsfolk_child_walk_4x4", "child"],
		["townsfolk_4dir/townsfolk_elderly_woman_walk_4x4", "old-woman"],
	];
	for (const [file, name] of WALKERS) {
		// oxlint-disable-next-line eslint/no-await-in-loop -- 原寸の画像を一枚ずつ処理してメモリの使用量を抑える。
		const source: Sheet = { image: await soften(join(walkersFolder, `${file}.png`), 8), columns: 4, rows: 4 };
		// Like the hero: one row per direction (front, left, right, back) becomes one column per
		// direction (down, up, left, right). Every frame is cut to the same box, the smallest that
		// holds all sixteen, so the feet stand on the bottom edge and nothing jumps between frames.
		const cells = KIT_ROW_FOR_COLUMN.flatMap((kitRow) => [0, 1, 2, 3].map((frame) => cell(source, frame, kitRow)));
		const { left, top, right, bottom } = sharedBounds(source.image, cells);
		const width = right - left + 1;
		const height = bottom - top + 1;
		const walker = new Img(width * 4, height * 4);
		KIT_ROW_FOR_COLUMN.forEach((kitRow, column) => {
			for (let frame = 0; frame < 4; frame++) {
				const from = cell(source, frame, kitRow);
				walker.blit(
					crop(source.image, { x: from.x + left, y: from.y + top, width, height }),
					column * width,
					frame * height,
				);
			}
		});
		save(`${WALKER_PREFIX}${name}`, walker);
	}
}

console.log(`Wrote ${written} images to src/client/assets/kit`);
