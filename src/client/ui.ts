import type { Items } from "../shared/save.ts";
import type { IconName } from "./game/art.ts";
import { TEXT } from "./game/content.ts";
import { ITEM_KINDS, ITEMS, MOBS, type ItemKind } from "./game/dungeon/content.ts";
import { isOpen } from "./game/dungeon/floor.ts";
import type { Run } from "./game/dungeon/run.ts";
import { MATERIALS } from "./game/farm.ts";
import { spread, type PlanPanel, type Sign } from "./game/signs.ts";
import type { Talk } from "./game/workTalk.ts";
import { screenSize } from "./screen.ts";

const CHARACTERS_PER_SECOND = 38;
const TOAST_MS = 2400;
const LOG_LINES = 3;
const FLOAT_MS = 900;
/** Size of one tile on the map, in canvas pixels, and the empty rim around the whole map. */
const MAP_TILE = 6;
const MAP_RIM = 3;

const MAP_COLORS = {
	/** Drawn under everything, a little larger than the floor, so the map has a dark outline. */
	outline: "rgb(6 10 18 / 88%)",
	floorSeen: "#86e6f2",
	floorRemembered: "#2f8799",
	hero: "#ffffff",
	mob: "#ff4b3a",
	chest: "#ffb52e",
	stairs: "#ffe14d",
	exit: "#f4ebd0",
	gate: "#b9a6ff",
	ink: "#0a0f1c",
} as const;

/** The hero's condition, as shown while exploring a dungeon. */
export interface Status {
	place: string;
	floor: number;
	level: number;
	xp: number;
	xpNext: number;
	hp: number;
	maxHp: number;
	food: number;
	light: number;
	gold: number;
	turn: number;
}

/** What a button (or its key) does right now. */
export interface Control {
	label: string;
	/** Name of the key that does the same, shown to players with a keyboard. */
	key: string;
	/** "attack" paints the large button red. */
	look?: "attack";
	/** True while the hero keeps doing this by themselves; pressing again stops it. */
	running?: boolean;
}

export interface Controls {
	main: Control | null;
	second: Control | null;
}

/** The monster the hero is fighting. */
export interface Target {
	name: string;
	hp: number;
	maxHp: number;
}

/** A sign of the village, and the point just below it on the screen, in CSS pixels. */
export type Tag = Omit<Sign, "x" | "y" | "z"> & { x: number; y: number };

export function element<T extends HTMLElement>(id: string, kind: new () => T): T {
	// oxlint-disable-next-line unicorn/prefer-query-selector -- ID を CSS セレクターとして解釈せず、そのまま検索する。
	const found = document.getElementById(id);
	if (!(found instanceof kind)) throw new Error(`要素 #${id} に ${kind.name} が必要です。`);
	return found;
}

function create<K extends keyof HTMLElementTagNameMap>(tag: K, text = ""): HTMLElementTagNameMap[K] {
	const node = document.createElement(tag);
	node.textContent = text;
	return node;
}

/** An `<img>` that gets its picture once the art has loaded (see `Ui.setIcons`). */
function icon(name: IconName): HTMLImageElement {
	const image = create("img");
	image.dataset["icon"] = name;
	image.alt = "";
	return image;
}

function isIconName(name: string | undefined): name is IconName {
	return ["gold", "bag", ...MATERIALS, ...ITEM_KINDS].some((known) => known === name);
}

const percent = (value: number, max: number) => `${Math.max(0, Math.min(100, (value / max) * 100))}%`;

/** A bar with a number: finds its parts inside the element with the given id. */
class Gauge {
	private readonly box: HTMLElement;
	private readonly fill: HTMLElement | null;
	private readonly label: HTMLElement | null;

	constructor(id: string) {
		this.box = element(id, HTMLElement);
		this.fill = this.box.querySelector<HTMLElement>(".ui-gauge-fill");
		this.label = this.box.querySelector<HTMLElement>("em");
	}

	set(value: number, max: number, text: string, warnWhenLow = false) {
		if (this.fill !== null) this.fill.style.width = percent(value, max);
		if (this.label !== null) this.label.textContent = text;
		this.box.classList.toggle("is-low", warnWhenLow && value / max < 0.3);
	}
}

function setControlNote(box: HTMLElement, control: Control | null) {
	box.hidden = control === null;
	const [key, label] = [box.querySelector("kbd"), box.querySelector("span")];
	if (key !== null) key.textContent = control?.key ?? "";
	if (label !== null) label.textContent = control?.label ?? "";
}

/** The HTML layer drawn over the game canvas: status, map, bag, messages, talk and buttons. */
export class Ui {
	/** The phone controls: the direction pad, the large button and the small one. */
	readonly pad = element("dpad", HTMLDivElement);
	readonly mainButton = element("touch-action", HTMLButtonElement);
	readonly secondButton = element("touch-second", HTMLButtonElement);
	readonly timeButton = element("time-toggle", HTMLButtonElement);
	/** Says how many people have stopped work; pressing it shows them. */
	readonly stoppedButton = element("stopped", HTMLButtonElement);
	/** Called when the player uses something from the bag. */
	onUseItem: ((item: ItemKind) => void) | null = null;

	private readonly loading = element("loading", HTMLDivElement);
	private readonly placeIcon = element("place-icon", HTMLElement);
	private readonly placeFloor = element("place-floor", HTMLElement);
	private readonly placeName = element("place-name", HTMLElement);
	private readonly stats = element("stats", HTMLElement);
	private readonly level = element("stat-level", HTMLElement);
	private readonly turn = element("stat-turn", HTMLElement);
	private readonly gold = element("stat-gold", HTMLElement);
	private readonly purse = element("purse-gold", HTMLElement);
	private readonly materials = element("materials", HTMLElement);
	private readonly chips = element("chips", HTMLElement);
	private readonly lightChip = element("chip-light", HTMLElement);
	private readonly xpGauge = new Gauge("gauge-xp");
	private readonly hpGauge = new Gauge("gauge-hp");
	private readonly foodGauge = new Gauge("gauge-food");
	private readonly minimap = element("minimap", HTMLElement);
	private readonly mapCanvas = element("minimap-canvas", HTMLCanvasElement);
	private readonly target = element("target", HTMLDivElement);
	private readonly targetName = element("target-name", HTMLElement);
	private readonly targetHp = element("target-hp", HTMLElement);
	private readonly logBox = element("log", HTMLElement);
	private readonly hotbar = element("hotbar", HTMLElement);
	private readonly help = element("help", HTMLParagraphElement);
	private readonly mainPrompt = element("prompt-main", HTMLElement);
	private readonly secondPrompt = element("prompt-second", HTMLElement);
	private controls = "";
	private readonly floaters = element("floaters", HTMLDivElement);
	private readonly inventory = element("inventory", HTMLElement);
	private readonly inventoryName = element("inventory-name", HTMLElement);
	private readonly inventoryHint = element("inventory-hint", HTMLElement);
	private readonly inventoryUse = element("inventory-use", HTMLButtonElement);
	private readonly dialogue = element("dialogue", HTMLDivElement);
	private readonly speaker = element("dialogue-speaker", HTMLDivElement);
	private readonly text = element("dialogue-text", HTMLParagraphElement);
	private readonly choices = element("dialogue-choices", HTMLDivElement);
	private readonly nextMark = element("dialogue-next", HTMLElement);
	private readonly toastBox = element("toast", HTMLDivElement);
	private readonly plan = element("plan", HTMLElement);
	private readonly planTitle = element("plan-title", HTMLElement);
	private readonly planNote = element("plan-count", HTMLElement);
	private readonly planCards = element("plan-cards", HTMLOListElement);
	private shownPlan = "";
	private readonly tagBox = element("tags", HTMLDivElement);
	/** The tags over the scene, and how much room each of them takes up. */
	private readonly tags = new Map<string, { box: HTMLElement; state: string; width: number; height: number }>();

	private readonly slots = new Map<ItemKind, HTMLButtonElement>();
	private readonly rows = new Map<ItemKind, HTMLButtonElement>();
	private readonly bagButton = create("button");
	private bag: Readonly<Record<ItemKind, number>> = { potion: 0, bread: 0, torch: 0, recall: 0 };
	private selected: ItemKind = "potion";
	private icons: Readonly<Record<IconName, string>> | null = null;
	private inDungeon = false;
	private bagOpen = false;

	private conversation: Talk | null = null;
	/** Which of the choices is picked, once they are shown. */
	private choice = 0;
	private lineIndex = 0;
	private shownCharacters = 0;
	private toastTimer: number | undefined;

	constructor() {
		this.buildBag();
		element("inventory-close", HTMLButtonElement).addEventListener("click", () => {
			this.toggleInventory(false);
		});
		this.inventoryUse.addEventListener("click", () => this.onUseItem?.(this.selected));
		// Tapping the dialogue box advances it, the same as the action button.
		this.dialogue.addEventListener("pointerdown", (event) => {
			event.stopPropagation();
			// Once there is something to choose, only the choices themselves can be tapped.
			if (!this.choosing) this.advanceDialogue();
		});
		window.addEventListener("keydown", (event) => {
			this.onKey(event);
		});
		this.setMode("town");
	}

	/** Gives every `<img data-icon>` of the furniture its picture. Call once the art has loaded. */
	setIcons(icons: Readonly<Record<IconName, string>>) {
		this.icons = icons;
		this.fillIcons(document.body);
	}

	/** Switches the furniture between the town and a dungeon. */
	setMode(mode: "town" | "dungeon") {
		this.inDungeon = mode === "dungeon";
		document.body.classList.toggle("in-dungeon", this.inDungeon);
		for (const part of [
			this.stats,
			this.chips,
			this.minimap,
			this.logBox,
			this.hotbar,
			this.placeIcon,
			this.placeFloor,
		]) {
			part.hidden = !this.inDungeon;
		}
		if (!this.inDungeon) this.placeName.textContent = TEXT.townName;
		this.help.textContent = this.inDungeon ? TEXT.helpDungeon : TEXT.helpTown;
		this.logBox.replaceChildren();
		this.toggleInventory(false);
		this.setTarget(null);
		this.setPlan(null);
		this.setTags([]);
		this.setStopped(0);
	}

	/** Writes where the hero stands (world units) on the page, so end-to-end tests can read it. */
	setPlayerSpot(x: number, z: number) {
		const [spotX, spotZ] = [x.toFixed(2), z.toFixed(2)];
		const { dataset } = document.body;
		if (dataset["playerX"] !== spotX) dataset["playerX"] = spotX;
		if (dataset["playerZ"] !== spotZ) dataset["playerZ"] = spotZ;
	}

	/** Gold kept in town. */
	setPurse(gold: number) {
		this.purse.textContent = `${gold.toLocaleString()} G`;
	}

	/** What the hero has of the things gathered while clearing the wasteland. Nothing is shown before the first piece. */
	setMaterials(items: Items) {
		this.materials.hidden = MATERIALS.every((material) => (items[material] ?? 0) === 0);
		for (const material of MATERIALS) {
			const count = this.materials.querySelector(`[data-material="${material}"]`);
			if (count !== null) count.textContent = (items[material] ?? 0).toLocaleString();
		}
	}

	setStatus(status: Status) {
		this.placeFloor.textContent = `B${status.floor}F`;
		this.placeName.textContent = status.place;
		this.level.textContent = `LV ${status.level}`;
		this.turn.textContent = `TURN ${status.turn}`;
		const goldText = this.gold.querySelector("b");
		if (goldText !== null) goldText.textContent = `${status.gold.toLocaleString()} G`;
		this.xpGauge.set(status.xp, status.xpNext, `${status.xp} / ${status.xpNext}`);
		this.hpGauge.set(status.hp, status.maxHp, `${status.hp} / ${status.maxHp}`, true);
		this.foodGauge.set(status.food, 100, `${status.food}%`, true);
		const light = this.lightChip.querySelector("b");
		if (light !== null) light.textContent = `${status.light}`;
		this.lightChip.classList.toggle("is-low", status.light < 30);
	}

	/** Shows how many of each thing the hero carries, on the quick slots and in the bag. */
	setItems(bag: Readonly<Record<ItemKind, number>>) {
		this.bag = bag;
		for (const kind of ITEM_KINDS) {
			const slot = this.slots.get(kind);
			const count = slot?.querySelector("b");
			if (slot !== undefined) slot.disabled = bag[kind] <= 0;
			if (count !== null && count !== undefined) count.textContent = `${bag[kind]}`;
			const row = this.rows.get(kind);
			const rowCount = row?.querySelector("b");
			row?.classList.toggle("is-empty", bag[kind] <= 0);
			if (rowCount !== null && rowCount !== undefined) rowCount.textContent = `×${bag[kind]}`;
		}
		this.select(this.selected);
	}

	/**
	 * Draws what the hero knows of the floor straight on the screen: its shape (bright where they
	 * are looking, dimmer where they only remember) and what stands on it.
	 *
	 *   white dot: the hero        red dot: a monster in view      orange square: a chest still shut
	 *   yellow notched square: stairs down  pale door: the way out          violet diamond: the gate home
	 */
	drawMap(run: Run) {
		const { plan, hero } = run;
		const canvas = this.mapCanvas;
		const width = plan.width * MAP_TILE + MAP_RIM * 2;
		const height = plan.depth * MAP_TILE + MAP_RIM * 2;
		if (canvas.width !== width || canvas.height !== height) {
			canvas.width = width;
			canvas.height = height;
		}
		const context = canvas.getContext("2d");
		if (context === null) return;
		context.setTransform(1, 0, 0, 1, 0, 0);
		context.clearRect(0, 0, width, height);
		context.translate(MAP_RIM, MAP_RIM);
		const T = MAP_TILE;
		const seen = (tx: number, tz: number) => run.seen[tz * plan.width + tx] === true;
		const known: { tx: number; tz: number }[] = [];
		for (let tz = 0; tz < plan.depth; tz++) {
			for (let tx = 0; tx < plan.width; tx++) if (seen(tx, tz) && isOpen(plan, tx, tz)) known.push({ tx, tz });
		}
		context.fillStyle = MAP_COLORS.outline;
		for (const { tx, tz } of known) context.fillRect(tx * T - 2, tz * T - 2, T + 4, T + 4);
		for (const { tx, tz } of known) {
			context.fillStyle = run.sees(tx, tz) ? MAP_COLORS.floorSeen : MAP_COLORS.floorRemembered;
			context.fillRect(tx * T, tz * T, T, T);
		}

		/** A filled square with a dark edge, a little smaller than a tile. */
		const square = (tx: number, tz: number, color: string) => {
			context.fillStyle = MAP_COLORS.ink;
			context.fillRect(tx * T, tz * T, T, T);
			context.fillStyle = color;
			context.fillRect(tx * T + 1, tz * T + 1, T - 2, T - 2);
		};
		const dot = (tx: number, tz: number, color: string, radius: number) => {
			context.beginPath();
			context.arc(tx * T + T / 2, tz * T + T / 2, radius + 1, 0, Math.PI * 2);
			context.fillStyle = MAP_COLORS.ink;
			context.fill();
			context.beginPath();
			context.arc(tx * T + T / 2, tz * T + T / 2, radius, 0, Math.PI * 2);
			context.fillStyle = color;
			context.fill();
		};
		if (run.floor === 1 && seen(plan.start.tx, plan.start.tz)) {
			// The way out: a little doorway.
			square(plan.start.tx, plan.start.tz, MAP_COLORS.exit);
			context.fillStyle = MAP_COLORS.ink;
			context.fillRect(plan.start.tx * T + 2, plan.start.tz * T + 2, T - 4, T - 2);
		}
		if (run.stairsOpen && seen(plan.stairs.tx, plan.stairs.tz)) {
			// The stairs down: a square with a step cut out of one corner.
			const { tx, tz } = plan.stairs;
			square(tx, tz, MAP_COLORS.stairs);
			context.fillStyle = MAP_COLORS.ink;
			context.fillRect(tx * T + 1, tz * T + 1, 2, 2);
		}
		if (run.gate !== null) {
			// The gate home: a diamond.
			const x = run.gate.tx * T + T / 2;
			const z = run.gate.tz * T + T / 2;
			for (const [size, color] of [
				[T * 0.9, MAP_COLORS.ink],
				[T * 0.65, MAP_COLORS.gate],
			] as const) {
				context.beginPath();
				context.moveTo(x, z - size);
				context.lineTo(x + size, z);
				context.lineTo(x, z + size);
				context.lineTo(x - size, z);
				context.closePath();
				context.fillStyle = color;
				context.fill();
			}
		}
		for (const chest of run.chests) {
			if (!chest.opened && seen(chest.tx, chest.tz)) square(chest.tx, chest.tz, MAP_COLORS.chest);
		}
		for (const mob of run.mobs) {
			// A mimic that has not stirred looks like any other chest here too, once it has been seen.
			if (mob.kind === "mimic" && !mob.awake) {
				if (seen(mob.tx, mob.tz)) square(mob.tx, mob.tz, MAP_COLORS.chest);
				continue;
			}
			// As on the main screen: only monsters the hero sees right now.
			if (run.sees(mob.tx, mob.tz)) dot(mob.tx, mob.tz, MAP_COLORS.mob, MOBS[mob.kind].boss ? T * 0.75 : T * 0.42);
		}
		dot(hero.tx, hero.tz, MAP_COLORS.hero, T * 0.5);
	}

	/**
	 * Shows the name and health of the monster being fought above its head, or hides them.
	 * The position is where the top of the monster is on screen, in CSS pixels.
	 */
	setTarget(target: Target | null, xPx = 0, yPx = 0) {
		this.target.hidden = target === null;
		if (target === null) return;
		// A tall monster near the top of the screen must not push its label under the status bar.
		const highest = this.stats.offsetTop + this.stats.offsetHeight + this.target.offsetHeight;
		this.target.style.left = `${xPx}px`;
		this.target.style.top = `${Math.max(yPx, highest)}px`;
		if (this.targetName.textContent !== target.name) this.targetName.textContent = target.name;
		const hp = `(HP ${target.hp} / ${target.maxHp})`;
		if (this.targetHp.textContent === hp) return;
		this.targetHp.textContent = hp;
		const fill = this.target.querySelector<HTMLElement>(".ui-gauge-fill");
		if (fill !== null) fill.style.width = percent(target.hp, target.maxHp);
	}

	/** Adds a line to the short list of things that just happened. */
	log(text: string, turn: number | null = null) {
		const line = create("p");
		if (turn !== null) line.append(create("b", `[Turn ${turn}]`));
		line.append(text);
		this.logBox.append(line);
		while (this.logBox.childElementCount > LOG_LINES) this.logBox.firstElementChild?.remove();
	}

	/** Shows a few words that drift up from a point on the screen (damage dealt, taken or healed; something gathered). */
	float(xPx: number, yPx: number, text: string, kind: "hit" | "hurt" | "heal" | "gain") {
		const label = create("span", text);
		label.className = `is-${kind}`;
		label.style.left = `${xPx}px`;
		label.style.top = `${yPx}px`;
		this.floaters.append(label);
		window.setTimeout(() => {
			label.remove();
		}, FLOAT_MS);
	}

	/** Shows the cards someone has in mind, or puts them away. */
	setPlan(plan: PlanPanel | null) {
		const state = JSON.stringify(plan);
		if (state === this.shownPlan) return;
		this.shownPlan = state;
		this.plan.hidden = plan === null;
		if (plan === null) return;
		this.planTitle.textContent = plan.title;
		this.planNote.textContent = plan.note;
		this.planCards.replaceChildren(
			...plan.rows.map(({ text, depth }, index) => {
				const row = create("li", text);
				row.style.setProperty("--depth", `${depth}`);
				if (index === plan.current) row.setAttribute("aria-current", "step");
				return row;
			}),
		);
	}

	/** Says how many people have stopped work, or nothing when nobody has. */
	setStopped(count: number) {
		this.stoppedButton.hidden = count === 0;
		const label = count === 0 ? "" : TEXT.stopped(count);
		if (this.stoppedButton.textContent !== label) this.stoppedButton.textContent = label;
	}

	/** Shows these over the scene, and takes away all others. Where two would overlap, the later one goes up. */
	setTags(tags: readonly Tag[]) {
		for (const [id, { box }] of this.tags) {
			if (tags.some((tag) => tag.id === id)) continue;
			box.remove();
			this.tags.delete(id);
		}
		const drawn = tags.map((tag) => ({ ...this.drawTag(tag), x: tag.x, y: tag.y }));
		for (const [index, y] of spread(drawn).entries()) {
			const one = drawn[index];
			if (one === undefined) continue;
			one.box.style.left = `${one.x}px`;
			one.box.style.top = `${y}px`;
		}
	}

	/** Writes a tag anew if it says something else now, and returns it with the room it takes up. */
	private drawTag(tag: Tag): { box: HTMLElement; width: number; height: number } {
		// The letters are as large as the screen allows.
		const state = JSON.stringify([tag.words, tag.goods, tag.full, screenSize()]);
		const last = this.tags.get(tag.id);
		if (last?.state === state) return last;
		const box = last?.box ?? create("div");
		if (last === undefined) {
			box.dataset["tag"] = tag.id;
			this.tagBox.append(box);
		}
		box.classList.toggle("is-speech", tag.words !== "");
		box.classList.toggle("is-full", tag.full);
		box.replaceChildren(tag.words);
		if (tag.goods !== null) {
			box.append(icon(tag.goods.icon), create("b", tag.goods.count));
			this.fillIcons(box);
		}
		// What someone says is drawn a little higher, to leave room for the tip below it.
		box.style.top = "0";
		const drawn = { box, state, width: box.offsetWidth, height: box.offsetHeight - box.offsetTop };
		this.tags.set(tag.id, drawn);
		return drawn;
	}

	get dialogueOpen(): boolean {
		return this.conversation !== null;
	}

	/** True while the choices at the end of a talk are shown. */
	get choosing(): boolean {
		return this.choices.hidden === false;
	}

	hideLoading() {
		this.loading.hidden = true;
	}

	showError(message: string) {
		this.loading.hidden = false;
		this.loading.textContent = message;
	}

	/**
	 * Says what the two controls do right now. On a phone these are the labels of the large and the
	 * small button; with a keyboard they are notes beside the keys' names. A control with no label
	 * has nothing to do: the large button is dimmed, the small one is not shown.
	 */
	setControls(controls: Controls) {
		const { main, second } = controls;
		const state = JSON.stringify(controls);
		if (state === this.controls) return;
		this.controls = state;
		this.mainButton.textContent = main?.label ?? "";
		this.mainButton.classList.toggle("is-idle", main === null);
		this.mainButton.classList.toggle("is-attack", main?.look === "attack");
		this.mainButton.classList.toggle("is-running", main?.running === true);
		this.secondButton.textContent = second?.label ?? "";
		this.secondButton.hidden = second === null;
		setControlNote(this.mainPrompt, main);
		setControlNote(this.secondPrompt, second);
	}

	setTimeLabel(label: string) {
		this.timeButton.textContent = label;
	}

	toast(message: string) {
		this.toastBox.textContent = message;
		this.toastBox.classList.add("is-visible");
		window.clearTimeout(this.toastTimer);
		this.toastTimer = window.setTimeout(() => {
			this.toastBox.classList.remove("is-visible");
		}, TOAST_MS);
	}

	startDialogue(conversation: Talk) {
		this.conversation = conversation;
		this.hideChoices();
		this.lineIndex = 0;
		this.shownCharacters = 0;
		this.speaker.textContent = conversation.speaker;
		this.text.textContent = "";
		this.dialogue.hidden = false;
	}

	/** Finishes the line being typed, or moves on to the next line (closing after the last). With choices shown, takes the one that is picked. */
	advanceDialogue() {
		if (this.conversation === null) return;
		if (this.choosing) {
			this.take(this.choice);
			return;
		}
		const line = this.conversation.lines[this.lineIndex] ?? "";
		if (this.shownCharacters < line.length) {
			this.shownCharacters = line.length;
			this.text.textContent = line;
			this.offerChoices();
			return;
		}
		this.lineIndex += 1;
		this.shownCharacters = 0;
		if (this.lineIndex >= this.conversation.lines.length) this.endDialogue();
	}

	/** Picks the choice so many places further on, going round at the ends. */
	moveChoice(places: number) {
		const buttons = [...this.choices.children];
		if (buttons.length === 0) return;
		this.choice = (this.choice + places + buttons.length) % buttons.length;
		for (const [index, button] of buttons.entries()) button.classList.toggle("is-selected", index === this.choice);
	}

	/** Types the current line out one character at a time. */
	update(deltaSec: number) {
		if (this.conversation === null) return;
		const line = this.conversation.lines[this.lineIndex] ?? "";
		if (this.shownCharacters >= line.length) return;
		this.shownCharacters = Math.min(line.length, this.shownCharacters + deltaSec * CHARACTERS_PER_SECOND);
		this.text.textContent = line.slice(0, Math.floor(this.shownCharacters));
		if (this.shownCharacters >= line.length) this.offerChoices();
	}

	private endDialogue() {
		this.conversation = null;
		this.dialogue.hidden = true;
		this.hideChoices();
	}

	private hideChoices() {
		this.choices.hidden = true;
		this.choices.replaceChildren();
		this.nextMark.hidden = false;
	}

	/** Shows the choices once the last line has been said. */
	private offerChoices() {
		const { conversation } = this;
		const choices = conversation?.choices ?? [];
		if (conversation === null || choices.length === 0 || this.lineIndex < conversation.lines.length - 1) return;
		this.choices.replaceChildren(
			...choices.map(({ label }, index) => {
				const button = create("button", label);
				button.type = "button";
				button.className = "ui-btn";
				button.addEventListener("click", () => {
					this.take(index);
				});
				return button;
			}),
		);
		this.choices.hidden = false;
		this.nextMark.hidden = true;
		this.choice = 0;
		this.moveChoice(0);
	}

	/** Takes a choice: the talk goes on with the answer to it, or is over. */
	private take(index: number) {
		const choice = this.conversation?.choices?.[index];
		this.endDialogue();
		const answer = choice?.choose() ?? null;
		if (answer !== null) this.startDialogue(answer);
	}

	/** Builds the quick slots along the bottom and the rows of the bag window. */
	private buildBag() {
		const list = element("inventory-list", HTMLUListElement);
		ITEM_KINDS.forEach((kind, index) => {
			const { name, hint } = ITEMS[kind];
			const slot = create("button");
			slot.type = "button";
			slot.title = `${name}：${hint}`;
			slot.setAttribute("aria-label", name);
			slot.append(create("kbd", `${index + 1}`), icon(kind), create("b"));
			slot.addEventListener("click", () => this.onUseItem?.(kind));
			this.hotbar.append(slot);
			this.slots.set(kind, slot);

			const row = create("button");
			row.type = "button";
			row.append(icon(kind), create("span", name), create("b"));
			row.addEventListener("click", () => {
				this.select(kind);
			});
			const item = create("li");
			item.append(row);
			list.append(item);
			this.rows.set(kind, row);
		});
		this.bagButton.type = "button";
		this.bagButton.title = TEXT.bag;
		this.bagButton.setAttribute("aria-label", TEXT.bag);
		this.bagButton.append(create("kbd", "I"), icon("bag"));
		this.bagButton.addEventListener("click", () => {
			this.toggleInventory(!this.bagOpen);
		});
		this.hotbar.append(this.bagButton);
	}

	private fillIcons(root: ParentNode) {
		if (this.icons === null) return;
		for (const image of root.querySelectorAll("img[data-icon]")) {
			if (!(image instanceof HTMLImageElement)) continue;
			const name = image.dataset["icon"];
			if (!isIconName(name)) continue;
			const url = this.icons[name];
			if (url !== undefined) image.src = url;
		}
	}

	private toggleInventory(open: boolean) {
		this.bagOpen = open;
		this.inventory.hidden = !open;
		this.bagButton.classList.toggle("is-open", open);
	}

	/** Marks a row of the bag window and shows what that thing does. */
	private select(kind: ItemKind) {
		this.selected = kind;
		for (const [rowKind, row] of this.rows) row.classList.toggle("is-selected", rowKind === kind);
		this.inventoryName.textContent = ITEMS[kind].name;
		this.inventoryHint.textContent = ITEMS[kind].hint;
		this.inventoryUse.disabled = this.bag[kind] <= 0;
	}

	/** Number keys use the quick slots; I opens the bag. Only underground, where there is a bag to use. */
	private onKey(event: KeyboardEvent) {
		if (!this.inDungeon || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
		const kind = ITEM_KINDS[Number(event.key) - 1];
		if (kind !== undefined) this.onUseItem?.(kind);
		else if (event.key === "i" || event.key === "I") this.toggleInventory(!this.bagOpen);
		else if (event.key === "Escape") this.toggleInventory(false);
	}
}
