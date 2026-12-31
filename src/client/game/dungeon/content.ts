// What lives in the dungeon and what can be carried. Numbers follow the original Dungeon Life.

export type MobKind =
	| "slime"
	| "bat"
	| "goblin"
	| "mushroom"
	| "skeleton"
	| "centipede"
	| "zombie"
	| "archer"
	| "spider"
	| "boar"
	| "orc"
	| "shaman"
	| "ghost"
	| "golem"
	| "mimic"
	| "kingSlime"
	| "skeletonKing";

export interface MobDef {
	name: string;
	hp: number;
	attack: number;
	xp: number;
	/** How often it acts: 100 is once per turn of the hero, 160 is about three turns in two. */
	speed: number;
	/** Chance that it wanders off in a random direction instead of closing in. */
	erratic: number;
	/** Share of every blow that its hide shrugs off. */
	armor: number;
	boss: boolean;
	/** What a boss calls to its side now and then. */
	minion: MobKind | null;
}

const mob = (name: string, hp: number, attack: number, xp: number, extra: Partial<MobDef> = {}): MobDef => ({
	name,
	hp,
	attack,
	xp,
	speed: 100,
	erratic: 0,
	armor: 0,
	boss: false,
	minion: null,
	...extra,
});

// The original's archers and shamans strike from afar and its spiders poison. Here every monster
// still fights hand to hand; only the numbers are taken over.
export const MOBS: Record<MobKind, MobDef> = {
	slime: mob("スライム", 12, 4, 4),
	bat: mob("コウモリ", 7, 3, 4, { speed: 160, erratic: 0.35 }),
	goblin: mob("ゴブリン", 15, 5, 6),
	mushroom: mob("キノコ人", 22, 6, 11),
	skeleton: mob("スケルトン", 20, 6, 8),
	centipede: mob("大ムカデ", 16, 6, 12, { speed: 150 }),
	zombie: mob("ゾンビ", 28, 7, 11, { speed: 70 }),
	archer: mob("ゴブリン弓兵", 11, 5, 9),
	spider: mob("毒グモ", 13, 4, 9, { speed: 130 }),
	boar: mob("大イノシシ", 30, 9, 16),
	orc: mob("オーク", 34, 9, 14, { speed: 80 }),
	shaman: mob("ゴブリン祈祷師", 14, 5, 14),
	ghost: mob("ゴースト", 15, 7, 14),
	golem: mob("ゴーレム", 55, 12, 24, { speed: 60, armor: 0.4 }),
	mimic: mob("ミミック", 30, 9, 22),
	kingSlime: mob("スライムキング", 95, 7, 70, { boss: true, minion: "slime" }),
	skeletonKing: mob("骸骨王", 90, 8, 80, { boss: true, minion: "skeleton" }),
};

/** Which monsters roam ordinary floors: from which floor on, and (if it ends) up to which. */
export const MONSTERS_BY_FLOOR: readonly { kind: MobKind; from: number; until?: number }[] = [
	{ kind: "slime", from: 1, until: 4 },
	{ kind: "bat", from: 1, until: 7 },
	{ kind: "goblin", from: 2, until: 6 },
	{ kind: "mushroom", from: 2, until: 4 },
	{ kind: "centipede", from: 3, until: 6 },
	{ kind: "boar", from: 4, until: 7 },
	{ kind: "skeleton", from: 6 },
	{ kind: "archer", from: 6 },
	{ kind: "zombie", from: 6 },
	{ kind: "spider", from: 7 },
	{ kind: "shaman", from: 7 },
	{ kind: "orc", from: 8 },
	{ kind: "ghost", from: 8 },
	{ kind: "golem", from: 9 },
];

/** The boss that waits on a boss floor. */
export const bossOf = (floor: number): MobKind => (floor >= 10 ? "skeletonKing" : "kingSlime");

/** What a stretch of floors is built from. */
export type Biome = "moss" | "crypt" | "lava" | "ice" | "temple";
export const BIOMES: readonly Biome[] = ["moss", "crypt", "lava", "ice", "temple"];
/**
 * The ruins are overgrown near the surface; below the first boss lie the old burial vaults.
 * The lava cave, the ice cave and the temple belong to dungeons that are still to be built.
 */
export const biomeOf = (floor: number): Biome => (floor <= 5 ? "moss" : "crypt");

export type ItemKind = "potion" | "bread" | "torch" | "recall";
export const ITEM_KINDS: readonly ItemKind[] = ["potion", "bread", "torch", "recall"];

export interface ItemDef {
	name: string;
	hint: string;
	/** How likely a chest is to hold it, relative to the others. */
	weight: number;
}

export const ITEMS: Record<ItemKind, ItemDef> = {
	potion: { name: "回復薬", hint: "HPを40%回復する", weight: 35 },
	bread: { name: "パン", hint: "満腹度を35回復する", weight: 30 },
	torch: { name: "松明", hint: "灯りを満タンにする", weight: 25 },
	recall: { name: "帰還の巻物", hint: "持ち物ごと町へ戻る", weight: 6 },
};

export const DUNGEON = {
	/** What a save knows it by. */
	id: "mossyRuins",
	name: "苔むす遺跡",
	/** Deepest floor that can be reached for now. A boss waits on every fifth floor. */
	floors: 10,
};

export const DUNGEON_TEXT = {
	floor: (floor: number) => `${DUNGEON.name} ${floor}階`,
	recallBlocked: "主の気配に阻まれて、巻物が働かない。",
	ateBread: "パンを食べた。",
	litTorch: "新しい松明に火をつけた。",
	readRecall: "帰還の巻物を読んだ。",
	critical: "会心の一撃！",
	defeatedMob: (name: string) => `${name}を倒した。`,
	pickedUpGold: (gold: number) => `${gold}Gを拾った。`,
	gateAppeared: "奥に帰還の門が現れた。",
	gateAndStairsAppeared: "奥に帰還の門と、下り階段が現れた。",
	levelUp: (level: number) => `レベルが${level}に上がった！`,
	mimicAwoke: "宝箱が牙をむいた！ ミミックだ！",
	openedChest: (gold: number, item: string) => `宝箱を開けた。${gold}Gと${item}を手に入れた。`,
	hungry: "お腹がすいてきた。",
	starving: "空腹で目が回る……。",
	torchReplaced: "松明が燃えつきた。新しい松明に火をつけた。",
	torchOut: "松明が燃えつきた。あたりが見えない。",
	starved: "空腹で力尽きた……。",
	defeatedByMob: (name: string) => `${name}に倒された……。`,
	mobCalledForHelp: (name: string) => `${name}が仲間を呼んだ！`,
} as const;

/** How much tougher monsters are at a given depth (1 on the first floor). */
export const healthScale = (depth: number) => (1 + 0.22 * (depth - 1) + 0.012 * (depth - 1) ** 2) * 1.03 ** (depth - 1);
export const attackScale = (depth: number) => (1 + 0.14 * (depth - 1) + 0.003 * (depth - 1) ** 2) * 1.02 ** (depth - 1);
/** Experience needed to go from a level to the next. */
export const xpToNext = (level: number) => Math.floor(16 * level ** 1.5 * (1 + level / 40));
