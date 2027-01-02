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
	wild: tiles.wild(61),
	cleared: tiles.cleared(62),
	waterfall: tiles.waterfall(71),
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
	// The wasteland
	weeds: sprites.weeds(161),
	bramble: sprites.bramble(162),
	stump: sprites.stump(163),
	"dead-tree": sprites.deadTree(164),
	"tile-mark": tiles.tileMark(),
	// Where the cut grass is heaped up, from empty to full
	"yard-0": sprites.yard(171, 0),
	"yard-1": sprites.yard(171, 0.35),
	"yard-2": sprites.yard(171, 0.65),
	"yard-3": sprites.yard(171, 1),
	// Where it is left to rot
	"compost-0": sprites.compost(172, 0),
	"compost-1": sprites.compost(172, 0.35),
	"compost-2": sprites.compost(172, 0.65),
	"compost-3": sprites.compost(172, 1),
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
