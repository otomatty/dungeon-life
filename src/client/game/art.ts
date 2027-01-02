import type { Texture } from "three";
import brambleUrl from "../assets/bramble.png";
import bushUrl from "../assets/bush.png";
import clearedUrl from "../assets/cleared.png";
import compost0Url from "../assets/compost-0.png";
import compost1Url from "../assets/compost-1.png";
import compost2Url from "../assets/compost-2.png";
import compost3Url from "../assets/compost-3.png";
import deadTreeUrl from "../assets/dead-tree.png";
import doorUrl from "../assets/door.png";
import flowersRedUrl from "../assets/flowers-red.png";
import flowersWhiteUrl from "../assets/flowers-white.png";
import lampGlowUrl from "../assets/lamp-glow.png";
import lampUrl from "../assets/lamp.png";
import lightRayUrl from "../assets/light-ray.png";
import pineUrl from "../assets/pine.png";
import planksUrl from "../assets/planks.png";
import rockWallUrl from "../assets/rock-wall.png";
import rockUrl from "../assets/rock.png";
import roofSlateUrl from "../assets/roof-slate.png";
import roofTerracottaUrl from "../assets/roof-terracotta.png";
import stumpUrl from "../assets/stump.png";
import tileMarkUrl from "../assets/tile-mark.png";
import treeAutumnUrl from "../assets/tree-autumn.png";
import treeBUrl from "../assets/tree-b.png";
import treeUrl from "../assets/tree.png";
import tuftUrl from "../assets/tuft.png";
import wallGroundUrl from "../assets/wall-ground.png";
import wallUpperUrl from "../assets/wall-upper.png";
import waterfallUrl from "../assets/waterfall.png";
import weedsUrl from "../assets/weeds.png";
import wildUrl from "../assets/wild.png";
import windowGlowUrl from "../assets/window-glow.png";
import windowUrl from "../assets/window.png";
import yard0Url from "../assets/yard-0.png";
import yard1Url from "../assets/yard-1.png";
import yard2Url from "../assets/yard-2.png";
import yard3Url from "../assets/yard-3.png";
import kitBarrelUrl from "../assets/kit/barrel.png";
import kitCampfireUrl from "../assets/kit/campfire.png";
import kitChestOpenUrl from "../assets/kit/chest-open.png";
import kitChestUrl from "../assets/kit/chest.png";
import kitCobbleUrl from "../assets/kit/cobble.png";
import kitCrateUrl from "../assets/kit/crate.png";
import kitCryptDarkUrl from "../assets/kit/crypt-dark.png";
import kitCryptFloorUrl from "../assets/kit/crypt-floor.png";
import kitCryptWallUrl from "../assets/kit/crypt-wall.png";
import kitDirtUrl from "../assets/kit/dirt.png";
import kitEntranceUrl from "../assets/kit/entrance.png";
import kitHealUrl from "../assets/kit/fx-heal.png";
import kitSlashUrl from "../assets/kit/fx-slash.png";
import kitGateUrl from "../assets/kit/gate.png";
import kitGrassUrl from "../assets/kit/grass.png";
import kitIceDarkUrl from "../assets/kit/ice-dark.png";
import kitIceFloorUrl from "../assets/kit/ice-floor.png";
import kitIceWallUrl from "../assets/kit/ice-wall.png";
import kitIconBagUrl from "../assets/kit/icon-bag.png";
import kitIconBreadUrl from "../assets/kit/icon-bread.png";
import kitIconGoldUrl from "../assets/kit/icon-gold.png";
import kitIconPotionUrl from "../assets/kit/icon-potion.png";
import kitIconRecallUrl from "../assets/kit/icon-recall.png";
import kitIconTorchUrl from "../assets/kit/icon-torch.png";
import kitKnightUrl from "../assets/kit/knight.png";
import kitLavaDarkUrl from "../assets/kit/lava-dark.png";
import kitLavaFloorUrl from "../assets/kit/lava-floor.png";
import kitLavaWallUrl from "../assets/kit/lava-wall.png";
import kitArcherUrl from "../assets/kit/mob-archer.png";
import kitBatUrl from "../assets/kit/mob-bat.png";
import kitBoarUrl from "../assets/kit/mob-boar.png";
import kitCentipedeUrl from "../assets/kit/mob-centipede.png";
import kitGhostUrl from "../assets/kit/mob-ghost.png";
import kitGoblinUrl from "../assets/kit/mob-goblin.png";
import kitGolemUrl from "../assets/kit/mob-golem.png";
import kitKingSlimeUrl from "../assets/kit/mob-king-slime.png";
import kitMimicUrl from "../assets/kit/mob-mimic.png";
import kitMushroomUrl from "../assets/kit/mob-mushroom.png";
import kitOrcUrl from "../assets/kit/mob-orc.png";
import kitShamanUrl from "../assets/kit/mob-shaman.png";
import kitSkeletonKingUrl from "../assets/kit/mob-skeleton-king.png";
import kitSkeletonUrl from "../assets/kit/mob-skeleton.png";
import kitSlimeUrl from "../assets/kit/mob-slime.png";
import kitSpiderUrl from "../assets/kit/mob-spider.png";
import kitZombieUrl from "../assets/kit/mob-zombie.png";
import kitMossDarkUrl from "../assets/kit/moss-dark.png";
import kitMossFloorUrl from "../assets/kit/moss-floor.png";
import kitMossWallUrl from "../assets/kit/moss-wall.png";
import kitChiefUrl from "../assets/kit/person-chief.png";
import kitMerchantUrl from "../assets/kit/person-merchant.png";
import kitTownswomanUrl from "../assets/kit/person-townswoman.png";
import kitRockUrl from "../assets/kit/rock.png";
import kitStairsUrl from "../assets/kit/stairs.png";
import kitTempleDarkUrl from "../assets/kit/temple-dark.png";
import kitTempleFloorUrl from "../assets/kit/temple-floor.png";
import kitTempleWallUrl from "../assets/kit/temple-wall.png";
import kitTorchUrl from "../assets/kit/torch.png";
import kitWalkChildUrl from "../assets/kit/walk-child.png";
import kitWalkFisherUrl from "../assets/kit/walk-fisher.png";
import kitWalkInnkeeperUrl from "../assets/kit/walk-innkeeper.png";
import kitWalkOldWomanUrl from "../assets/kit/walk-old-woman.png";
import kitWalkPeddlerUrl from "../assets/kit/walk-peddler.png";
import kitWalkShrineMaidenUrl from "../assets/kit/walk-shrine-maiden.png";
import kitWalkYoungManUrl from "../assets/kit/walk-young-man.png";
import kitWalkYoungWomanUrl from "../assets/kit/walk-young-woman.png";
import kitWaterUrl from "../assets/kit/water.png";
import kitWellUrl from "../assets/kit/well.png";
import type { Material } from "./farm.ts";
import type { Biome, ItemKind, MobKind } from "./dungeon/content.ts";
import type { NpcLook } from "./map.ts";
import { softTexture, spriteTexture, tileTexture } from "./texture.ts";

// Every image the game draws.
//
// The files in ../assets/kit come from the hand-made asset kit (run `bun run import-kit` to bring
// in a new version). They are the pictures the game is meant to have. The files directly in
// ../assets are stand-ins drawn by the generator in scripts/art (`bun run art`), used wherever
// the kit has no picture yet (trees, plants, houses, cliffs).

/** The stand-in art is drawn at this density. */
export const PIXELS_PER_UNIT = 32;

/** The kit's sprites are drawn finer than the stand-ins: this many of their pixels make one unit. */
export const KIT_PIXELS_PER_UNIT = 44;

/**
 * A few of the kit's objects (the dungeon entrance, the return gate) are drawn half as fine as
 * the rest, so they are shown with pixels twice the size to come out at the right height.
 */
export const COARSE_KIT_PIXELS_PER_UNIT = 22;

/** How many world units one repeat of a kit ground or wall texture covers (64 pixels at kit density). */
export const KIT_TEXTURE_SPAN = 64 / KIT_PIXELS_PER_UNIT;

/** A standing sprite, with its size in world units. */
export interface SpriteArt {
	texture: Texture;
	width: number;
	height: number;
}

/** A sprite with a mask that is white where it should shine at night (glass, lamp light). */
export interface GlowSpriteArt extends SpriteArt {
	glow: Texture;
}

/** Frames side by side in one image. `width` and `height` are the size of one frame. */
export interface StripArt extends SpriteArt {
	frames: number;
}

export type IconName = ItemKind | Material | "gold" | "bag";

/** The three textures a dungeon is built from. They repeat every KIT_TEXTURE_SPAN units. */
export interface DungeonTextures {
	floor: Texture;
	wall: Texture;
	/** Tops of walls and the ledge under the floor. */
	dark: Texture;
}

export interface Art {
	/**
	 * Sheets of the townspeople: 4 columns (facing) by 4 rows (frames). Most can walk in four
	 * directions; those in STANDING_LOOKS (map.ts) only have pictures seen from the front.
	 */
	characters: Record<NpcLook, HTMLImageElement>;
	/** The hero's sheet: 4 columns (facing down, up, left, right) by 4 rows (walk frames). */
	hero: HTMLImageElement;
	/** Monsters: four frames each (standing, moving, attacking, hurt). The two bosses have one. */
	mobs: Record<MobKind, StripArt>;
	dungeon: Record<Biome, DungeonTextures>;
	/** Addresses of the small pictures the screen furniture shows: the things in the bag, what the land yields, gold, the bag itself. */
	icons: Record<IconName, string>;
	/** Ground of the town: repeating textures, two units wide and two deep. */
	ground: {
		grass: Texture;
		dirt: Texture;
		cobble: Texture;
		/** Rough stone: the walls that hold up the terraces, and the sides of the stairs. */
		rock: Texture;
	};
	/** Repeating textures. One world unit is one tile, except where noted. */
	tiles: {
		rockWall: Texture;
		planks: Texture;
		/** Wasteland that nobody has cleared yet. */
		wild: Texture;
		/** The same ground once the weeds are cut: young grass with bare earth showing through. */
		cleared: Texture;
		/** Where the river drops, and the foam below. */
		waterfall: Texture;
		/** Two units wide and two deep. */
		water: Texture;
		/** One unit wide and one storey (1.5 units) tall. */
		wallGround: Texture;
		wallUpper: Texture;
		roofSlate: Texture;
		roofTerracotta: Texture;
	};
	sprites: {
		trees: readonly SpriteArt[];
		pine: SpriteArt;
		bush: SpriteArt;
		rock: SpriteArt;
		flowers: readonly SpriteArt[];
		tuft: SpriteArt;
		weeds: SpriteArt;
		bramble: SpriteArt;
		stump: SpriteArt;
		deadTree: SpriteArt;
		/** Lies on the ground around the tile the hero is about to work on. */
		tileMark: SpriteArt;
		/** Where the cut grass is heaped up, from empty to full. */
		yard: readonly SpriteArt[];
		compost: readonly SpriteArt[];
		barrel: SpriteArt;
		crate: SpriteArt;
		well: SpriteArt;
		campfire: SpriteArt;
		door: SpriteArt;
		window: GlowSpriteArt;
		lamp: GlowSpriteArt;
		/** Sunbeams over the town. */
		lightRay: SpriteArt;
		chest: SpriteArt;
		chestOpen: SpriteArt;
		torch: SpriteArt;
		stairs: SpriteArt;
		/** The stone doorway that leads into (and out of) the dungeon. */
		entrance: SpriteArt;
		/** The gate home that opens when a boss falls. */
		gate: SpriteArt;
		/** The flash of the hero's blade, four frames. */
		slash: StripArt;
		/** Light rising around someone who is healed, four frames. */
		heal: StripArt;
	};
}

async function loadImage(url: string): Promise<HTMLImageElement> {
	const image = new Image();
	image.src = url;
	await image.decode();
	return image;
}

function sized(image: HTMLImageElement, texture: Texture, pixelsPerUnit = PIXELS_PER_UNIT): SpriteArt {
	return { texture, width: image.width / pixelsPerUnit, height: image.height / pixelsPerUnit };
}

async function sprite(url: string, pixelsPerUnit = PIXELS_PER_UNIT): Promise<SpriteArt> {
	const image = await loadImage(url);
	return sized(image, spriteTexture(image), pixelsPerUnit);
}

const kitSprite = (url: string) => sprite(url, KIT_PIXELS_PER_UNIT);
const coarseKitSprite = (url: string) => sprite(url, COARSE_KIT_PIXELS_PER_UNIT);

async function strip(url: string, frames: number): Promise<StripArt> {
	const art = await kitSprite(url);
	return { ...art, width: art.width / frames, frames };
}

async function glowSprite(url: string, glowUrl: string): Promise<GlowSpriteArt> {
	const [art, glow] = await Promise.all([sprite(url), loadImage(glowUrl)]);
	return { ...art, glow: spriteTexture(glow) };
}

/** Light rays are stretched large and should look like soft haze, not like pixel art. */
async function softSprite(url: string): Promise<SpriteArt> {
	const image = await loadImage(url);
	return sized(image, softTexture(image));
}

async function tile(url: string): Promise<Texture> {
	return tileTexture(await loadImage(url));
}

/** Loads every entry of a record of promises, keeping the keys. */
async function all<K extends string, V>(entries: Record<K, Promise<V>>): Promise<Record<K, V>> {
	const pending: Promise<readonly [K, V]>[] = [];
	for (const key in entries) {
		if (Object.hasOwn(entries, key)) pending.push(entries[key].then((value) => [key, value]));
	}
	const resolved = Object.fromEntries<V>(await Promise.all(pending));
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 呼び出し元のオブジェクトリテラルの全キーをそのまま使うが、Object.fromEntries の型はキーを string に広げる。
	return resolved as Record<K, V>;
}

function dungeonTextures(floor: string, wall: string, dark: string): Promise<DungeonTextures> {
	return all({ floor: tile(floor), wall: tile(wall), dark: tile(dark) });
}

export async function loadArt(): Promise<Art> {
	const [characters, hero, mobs, dungeon, ground, tiles, trees, flowers, sprites] = await Promise.all([
		all<NpcLook, HTMLImageElement>({
			townswoman: loadImage(kitTownswomanUrl),
			chief: loadImage(kitChiefUrl),
			merchant: loadImage(kitMerchantUrl),
			fisher: loadImage(kitWalkFisherUrl),
			innkeeper: loadImage(kitWalkInnkeeperUrl),
			shrineMaiden: loadImage(kitWalkShrineMaidenUrl),
			peddler: loadImage(kitWalkPeddlerUrl),
			youngMan: loadImage(kitWalkYoungManUrl),
			youngWoman: loadImage(kitWalkYoungWomanUrl),
			child: loadImage(kitWalkChildUrl),
			oldWoman: loadImage(kitWalkOldWomanUrl),
		}),
		loadImage(kitKnightUrl),
		all<MobKind, StripArt>({
			slime: strip(kitSlimeUrl, 4),
			bat: strip(kitBatUrl, 4),
			goblin: strip(kitGoblinUrl, 4),
			mushroom: strip(kitMushroomUrl, 4),
			skeleton: strip(kitSkeletonUrl, 4),
			centipede: strip(kitCentipedeUrl, 4),
			zombie: strip(kitZombieUrl, 4),
			archer: strip(kitArcherUrl, 4),
			spider: strip(kitSpiderUrl, 4),
			boar: strip(kitBoarUrl, 4),
			orc: strip(kitOrcUrl, 4),
			shaman: strip(kitShamanUrl, 4),
			ghost: strip(kitGhostUrl, 4),
			golem: strip(kitGolemUrl, 4),
			mimic: strip(kitMimicUrl, 4),
			kingSlime: strip(kitKingSlimeUrl, 1),
			skeletonKing: strip(kitSkeletonKingUrl, 1),
		}),
		all<Biome, DungeonTextures>({
			moss: dungeonTextures(kitMossFloorUrl, kitMossWallUrl, kitMossDarkUrl),
			crypt: dungeonTextures(kitCryptFloorUrl, kitCryptWallUrl, kitCryptDarkUrl),
			lava: dungeonTextures(kitLavaFloorUrl, kitLavaWallUrl, kitLavaDarkUrl),
			ice: dungeonTextures(kitIceFloorUrl, kitIceWallUrl, kitIceDarkUrl),
			temple: dungeonTextures(kitTempleFloorUrl, kitTempleWallUrl, kitTempleDarkUrl),
		}),
		all({
			grass: tile(kitGrassUrl),
			dirt: tile(kitDirtUrl),
			cobble: tile(kitCobbleUrl),
			rock: tile(kitRockUrl),
		}),
		all({
			rockWall: tile(rockWallUrl),
			planks: tile(planksUrl),
			wild: tile(wildUrl),
			cleared: tile(clearedUrl),
			waterfall: tile(waterfallUrl),
			water: tile(kitWaterUrl),
			wallGround: tile(wallGroundUrl),
			wallUpper: tile(wallUpperUrl),
			roofSlate: tile(roofSlateUrl),
			roofTerracotta: tile(roofTerracottaUrl),
		}),
		Promise.all([sprite(treeUrl), sprite(treeBUrl), sprite(treeAutumnUrl)]),
		Promise.all([sprite(flowersRedUrl), sprite(flowersWhiteUrl)]),
		all({
			pine: sprite(pineUrl),
			bush: sprite(bushUrl),
			rock: sprite(rockUrl),
			tuft: sprite(tuftUrl),
			weeds: sprite(weedsUrl),
			bramble: sprite(brambleUrl),
			stump: sprite(stumpUrl),
			deadTree: sprite(deadTreeUrl),
			tileMark: sprite(tileMarkUrl),
			barrel: kitSprite(kitBarrelUrl),
			crate: kitSprite(kitCrateUrl),
			well: kitSprite(kitWellUrl),
			campfire: kitSprite(kitCampfireUrl),
			door: sprite(doorUrl),
			lightRay: softSprite(lightRayUrl),
			chest: kitSprite(kitChestUrl),
			chestOpen: kitSprite(kitChestOpenUrl),
			torch: kitSprite(kitTorchUrl),
			stairs: kitSprite(kitStairsUrl),
			entrance: coarseKitSprite(kitEntranceUrl),
			gate: coarseKitSprite(kitGateUrl),
		}),
	]);
	const [window, lamp, slash, heal, yard, compost] = await Promise.all([
		glowSprite(windowUrl, windowGlowUrl),
		glowSprite(lampUrl, lampGlowUrl),
		strip(kitSlashUrl, 4),
		strip(kitHealUrl, 4),
		Promise.all([sprite(yard0Url), sprite(yard1Url), sprite(yard2Url), sprite(yard3Url)]),
		Promise.all([sprite(compost0Url), sprite(compost1Url), sprite(compost2Url), sprite(compost3Url)]),
	]);

	return {
		characters,
		hero,
		mobs,
		dungeon,
		icons: {
			potion: kitIconPotionUrl,
			bread: kitIconBreadUrl,
			torch: kitIconTorchUrl,
			recall: kitIconRecallUrl,
			grass: weedsUrl,
			stone: rockUrl,
			wood: stumpUrl,
			gold: kitIconGoldUrl,
			bag: kitIconBagUrl,
		},
		ground,
		tiles,
		sprites: { ...sprites, trees, flowers, window, lamp, slash, heal, yard, compost },
	};
}
