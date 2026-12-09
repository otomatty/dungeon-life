// Generates the stand-in images into src/client/assets: the pictures the asset kit does not have
// yet (trees and plants, houses, cliffs, lamps). Everything else comes from the kit; see
// scripts/assets/import-kit.ts.
//
// The stand-ins are original and made by this script: nothing is downloaded or copied.
// Run it again after changing anything in this folder.
//
// Usage: bun run art

import { mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { type Img, writePng } from "./pixels.ts";
import * as sprites from "./sprites.ts";
import * as tiles from "./tiles.ts";

const outDir = path.resolve(import.meta.dirname, "../../src/client/assets");
mkdirSync(outDir, { recursive: true });
for (const file of readdirSync(outDir)) {
	if (file.endsWith(".png")) rmSync(path.join(outDir, file));
}

const images: Record<string, Img> = {
	// Ground
	"rock-wall": tiles.rockWall(41),
	planks: tiles.planks(51),
	// Buildings
	"wall-ground": tiles.wallGround(71),
	"wall-upper": tiles.wallUpper(72),
	"roof-slate": tiles.roof(tiles.SLATE, 81),
	"roof-terracotta": tiles.roof(tiles.TERRACOTTA, 82),
	door: tiles.door(91),
	// Plants and props
	tree: sprites.tree(101),
	"tree-b": sprites.tree(102),
	"tree-autumn": sprites.tree(103, true),
	pine: sprites.pine(111),
	bush: sprites.bush(121),
	rock: sprites.rock(131),
	"flowers-red": sprites.flowers(141, "#d9435e"),
	"flowers-white": sprites.flowers(142, "#f4f1e4"),
	tuft: sprites.tuft(151),
	"light-ray": sprites.lightRay(),
};

const windowArt = tiles.windowPane(95);
images["window"] = windowArt.image;
images["window-glow"] = windowArt.glow;
const lampArt = sprites.lamp();
images["lamp"] = lampArt.image;
images["lamp-glow"] = lampArt.glow;

for (const [name, image] of Object.entries(images)) writePng(path.join(outDir, `${name}.png`), image);
console.log(`Wrote ${Object.keys(images).length} images to ${path.relative(process.cwd(), outDir)}`);
