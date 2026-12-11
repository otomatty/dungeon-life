import type { Facing } from "../../../shared/save.ts";
import { createRandom, randomInt, type Random } from "../random.ts";
import {
	attackScale,
	DUNGEON,
	DUNGEON_TEXT,
	healthScale,
	ITEM_KINDS,
	ITEMS,
	MOBS,
	xpToNext,
	type ItemKind,
	type MobKind,
} from "./content.ts";
import { visibleTiles } from "./sight.ts";
import { generateFloor, isOpen, type FloorPlan, type Pos } from "./floor.ts";

// The rules of an expedition: the hero and the monsters take turns on a grid. One call to
// step(), wait(), use() or interact() is one turn of the hero, followed by the monsters' turns.
// Nothing here draws anything; the view reads the state and the events of the last turn.

export const DIRECTIONS: Record<Facing, Pos> = {
	up: { tx: 0, tz: -1 },
	down: { tx: 0, tz: 1 },
	left: { tx: -1, tz: 0 },
	right: { tx: 1, tz: 0 },
};

const HERO_HP = 72;
const HUNGER_EVERY = 12;
const LIGHT_EVERY = 8;
const SIGHT = 6;
/** The original game's knight takes a tenth less damage. */
const DAMAGE_TAKEN = 0.9;

export interface Hero extends Pos {
	facing: Facing;
	hp: number;
	maxHp: number;
	level: number;
	xp: number;
	/** 0 to 100. At 0 the hero starves. */
	food: number;
	/** 0 to 100. At 0 the torch is out and the hero sees only what is next to them. */
	light: number;
	/** Gold found on this expedition. It only counts once the hero is back in town. */
	gold: number;
	bag: Record<ItemKind, number>;
}

export interface Mob extends Pos {
	id: number;
	kind: MobKind;
	hp: number;
	maxHp: number;
	attack: number;
	/** Has noticed the hero. A mimic that has not is still pretending to be a chest. */
	awake: boolean;
	energy: number;
}

export interface Chest extends Pos {
	opened: boolean;
}

/** Something that happened during a turn, for the view to show. */
export type RunEvent =
	| { type: "say"; text: string }
	| { type: "strike"; by: "hero" | number; towards: Pos }
	| { type: "damage"; at: Pos; amount: number; onHero: boolean }
	| { type: "heal"; at: Pos; amount: number }
	| { type: "floor" };

export type Outcome = "escaped" | "cleared" | "dead";
export type Spot = "exit" | "stairs" | "gate" | null;

export class Run {
	floor = 1;
	plan: FloorPlan;
	readonly hero: Hero;
	mobs: Mob[] = [];
	chests: Chest[] = [];
	/** Which tiles of this floor the hero has seen so far (one entry per tile, row by row), for the map. */
	seen: boolean[] = [];
	/** Which tiles the hero sees right now. */
	visible: boolean[] = [];
	/** The way home that opens when a boss falls. */
	gate: Pos | null = null;
	outcome: Outcome | null = null;
	turn = 0;
	events: RunEvent[] = [];

	private readonly random: Random;
	private nextId = 1;
	private steps = 0;

	/** `floor`: where the run begins. Anything but the first floor is only for trying things out. */
	constructor(
		readonly seed: number,
		floor = 1,
	) {
		this.random = createRandom(seed);
		this.floor = Math.min(Math.max(1, Math.floor(floor)), DUNGEON.floors);
		this.plan = generateFloor(seed, this.floor);
		this.hero = {
			...this.plan.start,
			facing: "up",
			hp: HERO_HP,
			maxHp: HERO_HP,
			level: 1,
			xp: 0,
			food: 100,
			light: 100,
			gold: 0,
			bag: { potion: 2, bread: 2, torch: 1, recall: 0 },
		};
		this.enterFloor();
	}

	/** How far the hero can see, in tiles. */
	get sight(): number {
		return this.hero.light > 0 ? SIGHT : 1.5;
	}

	/** On a boss floor the stairs down stay shut until the boss has fallen; below the last floor there are none. */
	get stairsOpen(): boolean {
		if (!this.plan.boss) return true;
		return this.gate !== null && this.floor < DUNGEON.floors;
	}

	/** What the hero is standing on, if it can be used. */
	get spot(): Spot {
		const { hero, plan } = this;
		const on = (pos: Pos | null) => pos !== null && pos.tx === hero.tx && pos.tz === hero.tz;
		if (on(this.gate)) return "gate";
		if (this.stairsOpen && on(plan.stairs)) return "stairs";
		if (this.floor === 1 && on(plan.start)) return "exit";
		return null;
	}

	mobAt(tx: number, tz: number): Mob | undefined {
		return this.mobs.find((mob) => mob.tx === tx && mob.tz === tz);
	}

	chestAt(tx: number, tz: number): Chest | undefined {
		return this.chests.find((chest) => chest.tx === tx && chest.tz === tz);
	}

	/** Moves one tile, or attacks or opens whatever is in the way. */
	step(facing: Facing): boolean {
		if (this.outcome !== null) return false;
		this.events = [];
		const { hero } = this;
		hero.facing = facing;
		const offset = DIRECTIONS[facing];
		const tx = hero.tx + offset.tx;
		const tz = hero.tz + offset.tz;
		const mob = this.mobAt(tx, tz);
		const chest = this.chestAt(tx, tz);
		if (mob !== undefined && (mob.kind !== "mimic" || mob.awake)) this.attack(mob);
		else if (mob !== undefined) this.wakeMimic(mob);
		else if (chest !== undefined && !chest.opened) this.open(chest);
		else if (chest === undefined && isOpen(this.plan, tx, tz)) {
			hero.tx = tx;
			hero.tz = tz;
			this.walked();
		} else return false;
		this.endTurn();
		return true;
	}

	/** Lets a turn pass. */
	wait() {
		if (this.outcome !== null) return;
		this.events = [];
		this.endTurn();
	}

	use(item: ItemKind): boolean {
		const { hero } = this;
		if (this.outcome !== null || hero.bag[item] <= 0) return false;
		this.events = [];
		if (item === "recall" && this.plan.boss && this.gate === null) {
			this.say(DUNGEON_TEXT.recallBlocked);
			return false;
		}
		hero.bag[item]--;
		if (item === "potion") this.heal(Math.round(hero.maxHp * 0.4));
		else if (item === "bread") {
			hero.food = Math.min(100, hero.food + 35);
			this.say(DUNGEON_TEXT.ateBread);
		} else if (item === "torch") {
			hero.light = 100;
			this.say(DUNGEON_TEXT.litTorch);
		} else {
			this.say(DUNGEON_TEXT.readRecall);
			this.outcome = "escaped";
			return true;
		}
		this.endTurn();
		return true;
	}

	/** Uses the stairs, the exit or the gate the hero is standing on. */
	interact(): boolean {
		const spot = this.spot;
		if (this.outcome !== null || spot === null) return false;
		this.events = [];
		if (spot === "stairs") {
			this.floor++;
			this.plan = generateFloor(this.seed, this.floor);
			this.enterFloor();
			this.events.push({ type: "floor" });
			this.say(DUNGEON_TEXT.floor(this.floor));
		} else {
			// Only the gate behind the last boss counts as conquering the dungeon.
			this.outcome = spot === "gate" && this.floor >= DUNGEON.floors ? "cleared" : "escaped";
		}
		return true;
	}

	private enterFloor() {
		const { plan, hero } = this;
		hero.tx = plan.start.tx;
		hero.tz = plan.start.tz;
		hero.facing = "up";
		this.gate = null;
		this.seen = Array.from({ length: plan.width * plan.depth }, () => false);
		this.look();
		const depth = this.floor * 1.3;
		this.mobs = plan.monsters.map((spawn) => this.spawn(spawn.kind, spawn, depth));
		this.chests = [];
		for (const chest of plan.chests) {
			// A mimic is a monster that looks like a chest until someone touches it.
			if (chest.mimic) this.mobs.push(this.spawn("mimic", chest, depth));
			else this.chests.push({ tx: chest.tx, tz: chest.tz, opened: false });
		}
	}

	private spawn(kind: MobKind, at: Pos, depth: number): Mob {
		const def = MOBS[kind];
		const hp = Math.round(def.hp * healthScale(depth));
		return {
			id: this.nextId++,
			kind,
			tx: at.tx,
			tz: at.tz,
			hp,
			maxHp: hp,
			attack: def.attack * attackScale(depth),
			awake: false,
			energy: 0,
		};
	}

	private say(text: string) {
		this.events.push({ type: "say", text });
	}

	private heal(amount: number) {
		const { hero } = this;
		const gained = Math.min(amount, hero.maxHp - hero.hp);
		hero.hp += gained;
		if (gained > 0) this.events.push({ type: "heal", at: { tx: hero.tx, tz: hero.tz }, amount: gained });
	}

	private attack(mob: Mob) {
		const { hero, random } = this;
		const def = MOBS[mob.kind];
		const critical = random() < 0.08;
		const power = (8 + hero.level * 1.6) * (0.85 + random() * 0.3) * (critical ? 1.8 : 1);
		const amount = Math.max(1, Math.round(power * (1 - def.armor)));
		this.events.push(
			{ type: "strike", by: "hero", towards: { tx: mob.tx, tz: mob.tz } },
			{ type: "damage", at: { tx: mob.tx, tz: mob.tz }, amount, onHero: false },
		);
		if (critical) this.say(DUNGEON_TEXT.critical);
		mob.hp -= amount;
		mob.awake = true;
		if (mob.hp > 0) return;

		this.mobs = this.mobs.filter((other) => other !== mob);
		this.say(DUNGEON_TEXT.defeatedMob(def.name));
		if (random() < 0.3 || def.boss) {
			const gold = Math.round((def.boss ? 120 : randomInt(random, 3, 9)) * (1 + this.floor * 0.25));
			hero.gold += gold;
			this.say(DUNGEON_TEXT.pickedUpGold(gold));
		}
		this.gainXp(def.xp);
		if (def.boss) {
			// Where the dungeon goes on, the gate stands beside the stairs down.
			const last = this.floor >= DUNGEON.floors;
			this.gate = { tx: this.plan.stairs.tx + (last ? 0 : 2), tz: this.plan.stairs.tz };
			this.say(last ? DUNGEON_TEXT.gateAppeared : DUNGEON_TEXT.gateAndStairsAppeared);
		}
	}

	private gainXp(amount: number) {
		const { hero } = this;
		hero.xp += amount;
		while (hero.xp >= xpToNext(hero.level)) {
			hero.xp -= xpToNext(hero.level);
			hero.level++;
			hero.maxHp += 6 + Math.floor(hero.level / 5);
			this.say(DUNGEON_TEXT.levelUp(hero.level));
			this.heal(Math.round(hero.maxHp * 0.2));
		}
	}

	private wakeMimic(mob: Mob) {
		mob.awake = true;
		this.say(DUNGEON_TEXT.mimicAwoke);
	}

	private open(chest: Chest) {
		const { hero, random } = this;
		chest.opened = true;
		const gold = Math.round(randomInt(random, 15, 40) * (1 + this.floor * 0.3));
		hero.gold += gold;
		let roll = random() * ITEM_KINDS.reduce((sum, kind) => sum + ITEMS[kind].weight, 0);
		const found = ITEM_KINDS.find((kind) => (roll -= ITEMS[kind].weight) < 0) ?? "potion";
		hero.bag[found]++;
		this.say(DUNGEON_TEXT.openedChest(gold, ITEMS[found].name));
	}

	/** Walking makes the hero hungry and burns the torch down. */
	private walked() {
		const { hero } = this;
		this.steps++;
		if (this.steps % HUNGER_EVERY === 0 && hero.food > 0) {
			hero.food--;
			if (hero.food === 20) this.say(DUNGEON_TEXT.hungry);
			if (hero.food === 0) this.say(DUNGEON_TEXT.starving);
		}
		if (this.steps % LIGHT_EVERY === 0 && hero.light > 0) {
			hero.light--;
			if (hero.light === 0 && hero.bag.torch > 0) {
				hero.bag.torch--;
				hero.light = 100;
				this.say(DUNGEON_TEXT.torchReplaced);
			} else if (hero.light === 0) this.say(DUNGEON_TEXT.torchOut);
		}
	}

	/** Works out what the hero sees from where they stand, and remembers it. */
	private look() {
		const { hero, plan } = this;
		this.visible = visibleTiles(plan, hero, hero.light > 0);
		this.visible.forEach((seen, index) => {
			if (seen) this.seen[index] = true;
		});
	}

	/** True when the hero sees the tile right now. */
	sees(tx: number, tz: number): boolean {
		return tx >= 0 && tx < this.plan.width && this.visible[tz * this.plan.width + tx] === true;
	}

	private endTurn() {
		const { hero } = this;
		this.turn++;
		this.look();
		for (const mob of this.mobs.slice()) {
			if (this.outcome !== null) break;
			mob.energy += MOBS[mob.kind].speed;
			while (mob.energy >= 100 && this.outcome === null) {
				mob.energy -= 100;
				this.act(mob);
			}
		}
		if (this.outcome !== null) return;
		if (hero.food === 0) this.hurt(1, DUNGEON_TEXT.starved);
		else if (this.turn % 8 === 0) hero.hp = Math.min(hero.maxHp, hero.hp + 1);
	}

	private hurt(amount: number, lastWords: string) {
		const { hero } = this;
		hero.hp -= amount;
		this.events.push({ type: "damage", at: { tx: hero.tx, tz: hero.tz }, amount, onHero: true });
		if (hero.hp > 0) return;
		hero.hp = 0;
		this.say(lastWords);
		this.outcome = "dead";
	}

	private canSee(mob: Mob): boolean {
		const { hero } = this;
		const dx = hero.tx - mob.tx;
		const dz = hero.tz - mob.tz;
		const distance = Math.max(Math.abs(dx), Math.abs(dz));
		if (distance > SIGHT + 1) return false;
		// Walk the straight line between the two; any wall on it blocks the view.
		for (let i = 1; i < distance; i++) {
			if (!isOpen(this.plan, mob.tx + Math.round((dx * i) / distance), mob.tz + Math.round((dz * i) / distance))) {
				return false;
			}
		}
		return true;
	}

	private free(tx: number, tz: number): boolean {
		const { hero } = this;
		return (
			isOpen(this.plan, tx, tz) &&
			!(hero.tx === tx && hero.tz === tz) &&
			this.mobAt(tx, tz) === undefined &&
			this.chestAt(tx, tz) === undefined
		);
	}

	private act(mob: Mob) {
		const { hero, random } = this;
		const def = MOBS[mob.kind];
		if (mob.kind === "mimic" && !mob.awake) return;
		if (!mob.awake) {
			if (!this.canSee(mob)) return;
			mob.awake = true;
		}
		const dx = hero.tx - mob.tx;
		const dz = hero.tz - mob.tz;
		if (Math.abs(dx) + Math.abs(dz) === 1) {
			const raw = mob.attack * (0.85 + random() * 0.3);
			const defence = 2 + hero.level * 0.6;
			const amount = Math.max(1, Math.round(((raw * raw) / (raw + defence)) * DAMAGE_TAKEN));
			this.events.push({ type: "strike", by: mob.id, towards: { tx: hero.tx, tz: hero.tz } });
			this.hurt(amount, DUNGEON_TEXT.defeatedByMob(def.name));
			return;
		}
		// A boss calls for help now and then.
		if (def.minion !== null && this.turn % 6 === 0 && this.mobs.length < 6) {
			const spot = Object.values(DIRECTIONS)
				.map((offset) => ({ tx: mob.tx + offset.tx, tz: mob.tz + offset.tz }))
				.find((pos) => this.free(pos.tx, pos.tz));
			if (spot !== undefined) {
				const helper = this.spawn(def.minion, spot, this.floor * 1.3);
				helper.awake = true;
				this.mobs.push(helper);
				this.say(DUNGEON_TEXT.mobCalledForHelp(def.name));
				return;
			}
		}
		// Close in: prefer the longer of the two distances, fall back to the other.
		const options: Pos[] = [];
		const alongX = { tx: mob.tx + Math.sign(dx), tz: mob.tz };
		const alongZ = { tx: mob.tx, tz: mob.tz + Math.sign(dz) };
		if (random() < def.erratic) {
			const offset = Object.values(DIRECTIONS)[randomInt(random, 0, 3)];
			if (offset !== undefined) options.push({ tx: mob.tx + offset.tx, tz: mob.tz + offset.tz });
		}
		if (Math.abs(dx) >= Math.abs(dz)) options.push(alongX, alongZ);
		else options.push(alongZ, alongX);
		const next = options.find((pos) => (pos.tx !== mob.tx || pos.tz !== mob.tz) && this.free(pos.tx, pos.tz));
		if (next !== undefined) {
			mob.tx = next.tx;
			mob.tz = next.tz;
		}
	}
}
