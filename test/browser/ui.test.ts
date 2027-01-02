import { describe, expect, it, vi } from "vite-plus/test";
import { TEXT } from "../../src/client/game/content.ts";
import { ITEM_KINDS, ITEMS, type ItemKind } from "../../src/client/game/dungeon/content.ts";
import { Ui, type Status } from "../../src/client/ui.ts";
import { byId, usePage } from "./page.ts";

const STATUS: Status = {
	place: "苔むす遺跡",
	floor: 3,
	level: 4,
	xp: 20,
	xpNext: 80,
	hp: 50,
	maxHp: 100,
	food: 64,
	light: 75,
	gold: 1234,
	turn: 42,
};

const FULL_BAG: Record<ItemKind, number> = { potion: 2, bread: 1, torch: 3, recall: 0 };

function text(id: string): string {
	return byId(id, HTMLElement).textContent;
}

function fill(id: string): string | undefined {
	return byId(id, HTMLElement).querySelector<HTMLElement>(".ui-gauge-fill")?.style.width;
}

function shown(id: string): boolean {
	return byId(id, HTMLElement).hidden === false;
}

function press(key: string, init: KeyboardEventInit = {}): void {
	window.dispatchEvent(new KeyboardEvent("keydown", { key, ...init }));
}

function slot(kind: ItemKind): HTMLButtonElement {
	const found = byId("hotbar", HTMLElement).querySelector(`button[aria-label="${ITEMS[kind].name}"]`);
	if (!(found instanceof HTMLButtonElement)) throw new Error(`${kind} の枠がありません。`);
	return found;
}

function row(kind: ItemKind): HTMLButtonElement {
	const rows = [...byId("inventory-list", HTMLElement).querySelectorAll("button")];
	const found = rows.find((button) => button.textContent.includes(ITEMS[kind].name));
	if (found === undefined) throw new Error(`${kind} の行がありません。`);
	return found;
}

/** 町にいる状態の画面を作る。 */
function startUi(): Ui {
	return new Ui();
}

function dungeonUi(): Ui {
	const ui = new Ui();
	ui.setMode("dungeon");
	ui.setItems(FULL_BAG);
	return ui;
}

describe("the status display", () => {
	usePage();

	it("shows the town and hides the dungeon furniture when it starts", () => {
		startUi();
		expect(text("place-name")).toBe(TEXT.townName);
		expect(text("help")).toBe(TEXT.helpTown);
		for (const id of ["stats", "chips", "minimap", "log", "hotbar", "place-icon", "place-floor"]) {
			expect(shown(id), id).toBe(false);
		}
		expect(document.body.classList.contains("in-dungeon")).toBe(false);
	});

	it("shows the dungeon furniture and its help when the hero goes underground", () => {
		const ui = new Ui();
		ui.setMode("dungeon");
		for (const id of ["stats", "chips", "minimap", "log", "hotbar", "place-icon", "place-floor"]) {
			expect(shown(id), id).toBe(true);
		}
		expect(text("help")).toBe(TEXT.helpDungeon);
		expect(document.body.classList.contains("in-dungeon")).toBe(true);
	});

	it("shows place, floor, health, food, light, gold and turn", () => {
		const ui = dungeonUi();
		ui.setStatus(STATUS);
		expect(text("place-name")).toBe("苔むす遺跡");
		expect(text("place-floor")).toBe("B3F");
		expect(text("stat-level")).toBe("LV 4");
		expect(text("gauge-xp")).toContain("20 / 80");
		expect(text("gauge-hp")).toContain("50 / 100");
		expect(text("gauge-food")).toContain("64%");
		expect(text("chip-light")).toContain("75");
		expect(text("stat-gold")).toBe(`${(1234).toLocaleString()} G`);
		expect(text("stat-turn")).toBe("TURN 42");
	});

	it("fills the gauges in proportion to their value", () => {
		const ui = dungeonUi();
		ui.setStatus(STATUS);
		expect(fill("gauge-hp")).toBe("50%");
		expect(fill("gauge-food")).toBe("64%");
		expect(fill("gauge-xp")).toBe("25%");
		ui.setStatus({ ...STATUS, hp: -5 });
		expect(fill("gauge-hp")).toBe("0%");
		ui.setStatus({ ...STATUS, hp: 150 });
		expect(fill("gauge-hp")).toBe("100%");
	});

	it("warns when health, food or light run low", () => {
		const ui = dungeonUi();
		ui.setStatus(STATUS);
		for (const id of ["gauge-hp", "gauge-food", "chip-light"]) {
			expect(byId(id, HTMLElement).classList.contains("is-low"), id).toBe(false);
		}
		ui.setStatus({ ...STATUS, hp: 20, food: 10, light: 29 });
		for (const id of ["gauge-hp", "gauge-food", "chip-light"]) {
			expect(byId(id, HTMLElement).classList.contains("is-low"), id).toBe(true);
		}
		ui.setStatus({ ...STATUS, hp: 30, food: 30, light: 30 });
		for (const id of ["gauge-hp", "gauge-food", "chip-light"]) {
			expect(byId(id, HTMLElement).classList.contains("is-low"), id).toBe(false);
		}
	});

	it("never warns about experience, however little there is", () => {
		const ui = dungeonUi();
		ui.setStatus({ ...STATUS, xp: 0 });
		expect(byId("gauge-xp", HTMLElement).classList.contains("is-low")).toBe(false);
	});

	it("shows the gold kept in town", () => {
		const ui = new Ui();
		ui.setPurse(12345);
		expect(text("purse-gold")).toBe(`${(12345).toLocaleString()} G`);
	});

	it("shows what clearing the land has yielded, from the first piece on", () => {
		const ui = new Ui();
		ui.setMaterials({});
		expect(shown("materials")).toBe(false);
		ui.setMaterials({ grass: 1234, wood: 5 });
		expect(shown("materials")).toBe(true);
		const counts = [...document.querySelectorAll("#materials b")].map((count) => count.textContent);
		expect(counts).toEqual([(1234).toLocaleString(), "0", "5"]);
		// 迷宮の中では、町の部品と一緒に隠れる。
		ui.setMode("dungeon");
		expect(byId("materials", HTMLElement).offsetParent).toBeNull();
	});

	it("hides the dungeon furniture again and names the town when the hero comes back", () => {
		const ui = dungeonUi();
		ui.setStatus(STATUS);
		ui.log("何かが起きた");
		ui.setTarget({ name: "スライム", hp: 3, maxHp: 12 }, 10, 400);
		ui.setMode("town");
		expect(text("place-name")).toBe(TEXT.townName);
		expect(shown("stats")).toBe(false);
		expect(shown("target")).toBe(false);
		expect(byId("log", HTMLElement).children).toHaveLength(0);
		expect(text("help")).toBe(TEXT.helpTown);
	});

	it("shows and hides the loading cover and its error", () => {
		const ui = new Ui();
		expect(shown("loading")).toBe(true);
		ui.hideLoading();
		expect(shown("loading")).toBe(false);
		ui.showError("読み込めませんでした");
		expect(shown("loading")).toBe(true);
		expect(text("loading")).toBe("読み込めませんでした");
	});

	it("labels the time button", () => {
		const ui = new Ui();
		ui.setTimeLabel(TEXT.toNight);
		expect(ui.timeButton.textContent).toBe(TEXT.toNight);
	});

	it("gives the pictures their icons once the art has loaded", () => {
		const ui = new Ui();
		const icons = { gold: "data:image/png;base64,AA", bread: "data:image/png;base64,BB" };
		// 一部の絵しか渡さなくても、渡した絵だけが入り、残りはそのままになる。
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 一部の絵だけの Record を、テストのために作る。
		ui.setIcons(icons as unknown as Parameters<Ui["setIcons"]>[0]);
		const gold = document.querySelector<HTMLImageElement>("#purse img");
		const bread = document.querySelector<HTMLImageElement>("#gauge-food img");
		const torch = document.querySelector<HTMLImageElement>("#chip-light img");
		expect(gold?.getAttribute("src")).toBe(icons.gold);
		expect(bread?.getAttribute("src")).toBe(icons.bread);
		expect(torch?.getAttribute("src")).toBeNull();
		expect(document.querySelectorAll("#hotbar img")).toHaveLength(ITEM_KINDS.length + 1);
	});
});

describe("the bag", () => {
	usePage();

	it("shows how many of each thing the hero carries on the quick slots and in the bag", () => {
		dungeonUi();
		expect(slot("potion").querySelector("b")?.textContent).toBe("2");
		expect(slot("torch").querySelector("b")?.textContent).toBe("3");
		expect(row("bread").querySelector("b")?.textContent).toBe("×1");
	});

	it("numbers the quick slots from 1 and keeps the bag button last", () => {
		dungeonUi();
		const labels = [...byId("hotbar", HTMLElement).querySelectorAll("kbd")].map((key) => key.textContent);
		expect(labels).toEqual(["1", "2", "3", "4", "I"]);
	});

	it("disables the slots of things the hero does not have", () => {
		dungeonUi();
		expect(slot("potion").disabled).toBe(false);
		expect(slot("recall").disabled).toBe(true);
		expect(row("recall").classList.contains("is-empty")).toBe(true);
		expect(row("potion").classList.contains("is-empty")).toBe(false);
	});

	it("starts shut and opens and closes from the bag button", () => {
		dungeonUi();
		const button = byId("hotbar", HTMLElement).querySelector<HTMLButtonElement>("button:last-child");
		expect(shown("inventory")).toBe(false);
		button?.click();
		expect(shown("inventory")).toBe(true);
		expect(button?.classList.contains("is-open")).toBe(true);
		button?.click();
		expect(shown("inventory")).toBe(false);
		expect(button?.classList.contains("is-open")).toBe(false);
	});

	it("closes from its close button", () => {
		dungeonUi();
		press("i");
		byId("inventory-close", HTMLButtonElement).click();
		expect(shown("inventory")).toBe(false);
	});

	it("opens with I and closes with I or Escape", () => {
		dungeonUi();
		press("i");
		expect(shown("inventory")).toBe(true);
		press("I");
		expect(shown("inventory")).toBe(false);
		press("I");
		press("Escape");
		expect(shown("inventory")).toBe(false);
	});

	it("shows what the chosen thing does and marks its row", () => {
		dungeonUi();
		row("torch").click();
		expect(text("inventory-name")).toBe(ITEMS.torch.name);
		expect(text("inventory-hint")).toBe(ITEMS.torch.hint);
		expect(row("torch").classList.contains("is-selected")).toBe(true);
		expect(row("potion").classList.contains("is-selected")).toBe(false);
		expect(byId("inventory-use", HTMLButtonElement).disabled).toBe(false);
	});

	it("cannot use something the hero does not have", () => {
		dungeonUi();
		row("recall").click();
		expect(byId("inventory-use", HTMLButtonElement).disabled).toBe(true);
	});

	it("uses the chosen thing from the bag", () => {
		const ui = dungeonUi();
		const used: ItemKind[] = [];
		ui.onUseItem = (kind) => {
			used.push(kind);
		};
		row("bread").click();
		byId("inventory-use", HTMLButtonElement).click();
		expect(used).toEqual(["bread"]);
	});

	it("uses a thing from its quick slot or its number key", () => {
		const ui = dungeonUi();
		const used: ItemKind[] = [];
		ui.onUseItem = (kind) => {
			used.push(kind);
		};
		slot("torch").click();
		press("1");
		press("4");
		expect(used).toEqual(["torch", "potion", "recall"]);
	});

	it("ignores keys with modifiers, held keys and numbers beyond the slots", () => {
		const ui = dungeonUi();
		const used: ItemKind[] = [];
		ui.onUseItem = (kind) => {
			used.push(kind);
		};
		press("1", { ctrlKey: true });
		press("1", { metaKey: true });
		press("1", { altKey: true });
		press("1", { repeat: true });
		press("5");
		press("x");
		press("i", { ctrlKey: true });
		expect(used).toEqual([]);
		expect(shown("inventory")).toBe(false);
	});

	it("leaves the keys alone in town, where there is no bag", () => {
		const ui = new Ui();
		const used: ItemKind[] = [];
		ui.onUseItem = (kind) => {
			used.push(kind);
		};
		press("1");
		press("i");
		expect(used).toEqual([]);
		expect(shown("inventory")).toBe(false);
	});

	it("does nothing when something is used but nobody is listening", () => {
		dungeonUi();
		press("1");
		slot("potion").click();
		byId("inventory-use", HTMLButtonElement).click();
		expect(shown("inventory")).toBe(false);
	});

	it("shuts the bag when the hero changes places", () => {
		const ui = dungeonUi();
		press("i");
		ui.setMode("town");
		expect(shown("inventory")).toBe(false);
	});

	it("updates the use button when the bag changes", () => {
		const ui = dungeonUi();
		row("recall").click();
		ui.setItems({ ...FULL_BAG, recall: 1 });
		expect(byId("inventory-use", HTMLButtonElement).disabled).toBe(false);
		expect(slot("recall").disabled).toBe(false);
	});
});

describe("the log", () => {
	usePage();

	it("shows a line with the turn it happened on", () => {
		const ui = dungeonUi();
		ui.log("スライムを倒した。", 7);
		const line = byId("log", HTMLElement).firstElementChild;
		expect(line?.textContent).toBe("[Turn 7]スライムを倒した。");
		expect(line?.querySelector("b")?.textContent).toBe("[Turn 7]");
	});

	it("shows a line without a turn number when it has none", () => {
		const ui = dungeonUi();
		ui.log("宝箱を開けた。");
		const line = byId("log", HTMLElement).firstElementChild;
		expect(line?.textContent).toBe("宝箱を開けた。");
		expect(line?.querySelector("b")).toBeNull();
	});

	it("keeps only the newest three lines", () => {
		const ui = dungeonUi();
		for (const number of [1, 2, 3, 4, 5]) ui.log(`line ${number}`);
		const lines = [...byId("log", HTMLElement).children].map((line) => line.textContent);
		expect(lines).toEqual(["line 3", "line 4", "line 5"]);
	});
});

describe("the toast", () => {
	usePage();

	it("shows a message and takes it away after a while", () => {
		vi.useFakeTimers();
		try {
			const ui = new Ui();
			ui.toast("旅の記録を残しました");
			expect(text("toast")).toBe("旅の記録を残しました");
			expect(byId("toast", HTMLElement).classList.contains("is-visible")).toBe(true);
			vi.advanceTimersByTime(2399);
			expect(byId("toast", HTMLElement).classList.contains("is-visible")).toBe(true);
			vi.advanceTimersByTime(1);
			expect(byId("toast", HTMLElement).classList.contains("is-visible")).toBe(false);
		} finally {
			vi.useRealTimers();
		}
	});

	it("restarts the wait when a new message arrives", () => {
		vi.useFakeTimers();
		try {
			const ui = new Ui();
			ui.toast("一つ目");
			vi.advanceTimersByTime(2000);
			ui.toast("二つ目");
			vi.advanceTimersByTime(2000);
			expect(text("toast")).toBe("二つ目");
			expect(byId("toast", HTMLElement).classList.contains("is-visible")).toBe(true);
			vi.advanceTimersByTime(400);
			expect(byId("toast", HTMLElement).classList.contains("is-visible")).toBe(false);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe("the dialogue", () => {
	usePage();
	const talk = { speaker: "ミナ", lines: ["こんにちは。", "いい天気ですね。"] };

	it("is closed until a conversation starts", () => {
		const ui = new Ui();
		expect(ui.dialogueOpen).toBe(false);
		expect(shown("dialogue")).toBe(false);
	});

	it("opens with the speaker's name and an empty line", () => {
		const ui = new Ui();
		ui.startDialogue(talk);
		expect(ui.dialogueOpen).toBe(true);
		expect(shown("dialogue")).toBe(true);
		expect(text("dialogue-speaker")).toBe("ミナ");
		expect(text("dialogue-text")).toBe("");
	});

	it("types the line out one character at a time", () => {
		const ui = new Ui();
		ui.startDialogue(talk);
		ui.update(1 / 38);
		expect(text("dialogue-text")).toBe("こ");
		ui.update(3 / 38);
		expect(text("dialogue-text")).toBe("こんにち");
		ui.update(10);
		expect(text("dialogue-text")).toBe("こんにちは。");
	});

	it("shows the whole line first and moves on to the next one when sent again", () => {
		const ui = new Ui();
		ui.startDialogue(talk);
		ui.update(1 / 38);
		ui.advanceDialogue();
		expect(text("dialogue-text")).toBe("こんにちは。");
		ui.advanceDialogue();
		expect(ui.dialogueOpen).toBe(true);
		expect(text("dialogue-text")).toBe("こんにちは。");
		ui.update(10);
		expect(text("dialogue-text")).toBe("いい天気ですね。");
	});

	it("closes after the last line", () => {
		const ui = new Ui();
		ui.startDialogue({ speaker: "ミナ", lines: ["ひとこと。"] });
		ui.advanceDialogue();
		ui.advanceDialogue();
		expect(ui.dialogueOpen).toBe(false);
		expect(shown("dialogue")).toBe(false);
	});

	it("advances when the box is tapped, without letting the tap reach the game", () => {
		const ui = new Ui();
		ui.startDialogue({ speaker: "ミナ", lines: ["ひとこと。"] });
		let reached = false;
		document.body.addEventListener("pointerdown", () => {
			reached = true;
		});
		byId("dialogue", HTMLElement).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
		expect(text("dialogue-text")).toBe("ひとこと。");
		byId("dialogue", HTMLElement).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
		expect(ui.dialogueOpen).toBe(false);
		expect(reached).toBe(false);
	});

	it("does nothing when there is no conversation to advance or type", () => {
		const ui = new Ui();
		ui.advanceDialogue();
		ui.update(1);
		expect(ui.dialogueOpen).toBe(false);
		expect(text("dialogue-text")).toBe("");
	});

	it("stops typing once the line is complete", () => {
		const ui = new Ui();
		ui.startDialogue(talk);
		ui.update(10);
		ui.update(10);
		expect(text("dialogue-text")).toBe("こんにちは。");
	});
});

const choiceButtons = () => [...byId("dialogue-choices", HTMLElement).querySelectorAll("button")];
const selected = () => choiceButtons().filter((button) => button.classList.contains("is-selected"));
/** 2 行話してから、2 つの答えを出す会話。選んだ答えを `chosen` に残す。 */
function ask(answer: { speaker: string; lines: string[] } | null = null) {
	const chosen: string[] = [];
	const choice = (label: string) => ({
		label,
		choose: () => {
			chosen.push(label);
			return answer;
		},
	});
	const ui = new Ui();
	ui.startDialogue({ speaker: "ミナ", lines: ["ねえ。", "手伝う？"], choices: [choice("うん"), choice("いいえ")] });
	return { ui, chosen };
}

const tag = (id: string) => byId("tags", HTMLElement).querySelector<HTMLElement>(`[data-tag="${id}"]`);

describe("the choices at the end of a talk", () => {
	usePage();
	it("are shown once the last line has been said, with the first one picked", () => {
		const { ui } = ask();
		ui.update(10);
		expect(shown("dialogue-choices")).toBe(false);
		ui.advanceDialogue();
		expect(ui.choosing).toBe(false);
		ui.update(10);
		expect(ui.choosing).toBe(true);
		expect(choiceButtons().map((button) => button.textContent)).toEqual(["うん", "いいえ"]);
		expect(selected()).toEqual([choiceButtons()[0]]);
		expect(shown("dialogue-next")).toBe(false);
	});

	it("are shown at once when the last line is hurried along", () => {
		const { ui } = ask();
		for (let times = 0; times < 3; times++) ui.advanceDialogue();
		expect(text("dialogue-text")).toBe("手伝う？");
		expect(ui.choosing).toBe(true);
	});

	it("are gone through with the keys, round and round, and taken with the button", () => {
		const { ui, chosen } = ask();
		ui.moveChoice(1);
		for (let times = 0; times < 3; times++) ui.advanceDialogue();
		ui.moveChoice(-1);
		expect(selected()).toEqual([choiceButtons()[1]]);
		ui.moveChoice(1);
		ui.moveChoice(1);
		ui.advanceDialogue();
		expect(chosen).toEqual(["いいえ"]);
		expect(ui.dialogueOpen).toBe(false);
		expect(ui.choosing).toBe(false);
	});

	it("are taken with a tap on them, but not with one beside them", () => {
		const { ui, chosen } = ask();
		for (let times = 0; times < 3; times++) ui.advanceDialogue();
		byId("dialogue", HTMLElement).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
		expect(chosen).toEqual([]);
		choiceButtons()[1]?.click();
		expect(chosen).toEqual(["いいえ"]);
		expect(ui.dialogueOpen).toBe(false);
	});

	it("lead on to an answer, which ends like any other talk", () => {
		const { ui } = ask({ speaker: "ミナ", lines: ["ありがとう。"] });
		for (let times = 0; times < 4; times++) ui.advanceDialogue();
		expect(ui.dialogueOpen).toBe(true);
		expect(ui.choosing).toBe(false);
		ui.update(10);
		expect(text("dialogue-text")).toBe("ありがとう。");
		expect(shown("dialogue-next")).toBe(true);
		ui.advanceDialogue();
		expect(ui.dialogueOpen).toBe(false);
	});
});

describe("the work of the village", () => {
	usePage();
	it("shows the cards someone has in mind, and which of them they are at", () => {
		const ui = new Ui();
		expect(shown("plan")).toBe(false);
		const rows = [
			{ text: "ずっと くり返す", depth: 0 },
			{ text: "刈る 草", depth: 1 },
		];
		const plan = { title: "若者の段取り", note: "2 / 6", rows, current: 1 };
		ui.setPlan(plan);
		ui.setPlan({ ...plan });
		expect(shown("plan")).toBe(true);
		expect(text("plan-title")).toBe("若者の段取り");
		expect(text("plan-count")).toBe("2 / 6");
		const cards = [...byId("plan-cards", HTMLElement).children];
		expect(cards.map((card) => card.textContent)).toEqual(["ずっと くり返す", "刈る 草"]);
		const [outer, inner] = cards.map((card) => card.getBoundingClientRect().left);
		expect(inner, "what stands inside is set in").toBeGreaterThan((outer ?? 0) + 5);
		expect(cards.map((card) => card.getAttribute("aria-current"))).toEqual([null, "step"]);
		ui.setPlan(null);
		expect(shown("plan")).toBe(false);
	});

	it("says how many people have stopped work, and nothing when nobody has", () => {
		const ui = new Ui();
		expect(shown("stopped")).toBe(false);
		ui.setStopped(2);
		expect(shown("stopped")).toBe(true);
		expect(ui.stoppedButton.textContent).toBe("2人が手を止めている");
		ui.setStopped(0);
		expect(shown("stopped")).toBe(false);
	});

	it("hangs what people say and carry over their heads, and how full it is over a store", () => {
		const ui = new Ui();
		ui.setTags([
			{ id: "yard", words: "", goods: { icon: "grass", count: "12 / 12" }, full: true, x: 40, y: 90 },
			{ id: "youngMan", words: "置けないよ", goods: { icon: "grass", count: "4" }, full: false, x: 200, y: 120 },
			{ id: "child", words: "見てるよ", goods: null, full: false, x: 10, y: 10 },
		]);
		expect(tag("yard")?.textContent).toBe("12 / 12");
		expect(tag("yard")?.className).toBe("is-full");
		expect(tag("youngMan")?.textContent).toBe("置けないよ4");
		expect(tag("youngMan")?.className).toBe("is-speech");
		expect(tag("youngMan")?.style.left).toBe("200px");
		expect(tag("child")?.querySelector("img")).toBeNull();

		const before = tag("youngMan");
		ui.setTags([{ id: "youngMan", words: "", goods: { icon: "grass", count: "4" }, full: false, x: 210, y: 120 }]);
		expect(tag("youngMan"), "the same tag, moved").toBe(before);
		expect(before?.style.left).toBe("210px");
		expect(before?.className).toBe("");
		expect(tag("yard")).toBeNull();
		expect(tag("child")).toBeNull();
	});

	it("hangs one tag above the other where two people stand side by side, so that both can be read", () => {
		const ui = new Ui();
		const grass = { icon: "grass", count: "7" } as const;
		const two = (apart: number) => [
			{ id: "youngMan", words: "こうやって……", goods: grass, full: false, x: 200, y: 120 },
			{ id: "fisher", words: "ふむふむ", goods: null, full: false, x: 200 + apart, y: 120 },
		];
		const edges = (id: string) => tag(id)?.getBoundingClientRect() ?? new DOMRect();
		ui.setTags(two(40));
		expect(edges("fisher").bottom).toBeLessThanOrEqual(edges("youngMan").top);
		expect(tag("youngMan")?.style.top).toBe("120px");
		expect(tag("fisher")?.style.left).toBe("240px");
		ui.setTags(two(300));
		expect(edges("fisher").bottom).toBeCloseTo(edges("youngMan").bottom);
	});

	it("is put away while the hero is underground", () => {
		const ui = new Ui();
		ui.setPlan({ title: "若者の段取り", note: "", rows: [], current: null });
		ui.setStopped(1);
		ui.setTags([{ id: "yard", words: "", goods: { icon: "grass", count: "1 / 12" }, full: false, x: 1, y: 1 }]);
		ui.setMode("dungeon");
		expect(shown("plan")).toBe(false);
		expect(shown("stopped")).toBe(false);
		expect(tag("yard")).toBeNull();
	});
});

describe("the controls", () => {
	usePage();

	it("labels the large button and shows the key beside it", () => {
		const ui = new Ui();
		ui.setControls({ main: { label: TEXT.talk, key: "Space" }, second: null });
		expect(ui.mainButton.textContent).toBe(TEXT.talk);
		expect(text("prompt-main")).toBe("Space" + TEXT.talk);
		expect(shown("prompt-main")).toBe(true);
		expect(ui.mainButton.classList.contains("is-idle")).toBe(false);
	});

	it("dims the large button and hides both notes when there is nothing to do", () => {
		const ui = new Ui();
		ui.setControls({ main: { label: TEXT.talk, key: "Space" }, second: { label: TEXT.wait, key: "E" } });
		ui.setControls({ main: null, second: null });
		expect(ui.mainButton.textContent).toBe("");
		expect(ui.mainButton.classList.contains("is-idle")).toBe(true);
		expect(shown("prompt-main")).toBe(false);
		expect(shown("prompt-second")).toBe(false);
	});

	it("paints the large button red for an attack and marks it while it keeps going", () => {
		const ui = dungeonUi();
		ui.setControls({ main: { label: TEXT.auto.attack, key: "F", look: "attack" }, second: null });
		expect(ui.mainButton.classList.contains("is-attack")).toBe(true);
		expect(ui.mainButton.classList.contains("is-running")).toBe(false);
		ui.setControls({
			main: { label: TEXT.autoRunning.attack, key: "F", look: "attack", running: true },
			second: null,
		});
		expect(ui.mainButton.textContent).toBe(TEXT.autoRunning.attack);
		expect(ui.mainButton.classList.contains("is-attack")).toBe(true);
		expect(ui.mainButton.classList.contains("is-running")).toBe(true);
		ui.setControls({ main: { label: TEXT.auto.explore, key: "F" }, second: null });
		expect(ui.mainButton.classList.contains("is-attack")).toBe(false);
		expect(ui.mainButton.classList.contains("is-running")).toBe(false);
	});

	it("shows the small button and its note only when it has something to do", () => {
		const ui = dungeonUi();
		expect(ui.secondButton.hidden).toBe(true);
		ui.setControls({ main: null, second: { label: TEXT.descend, key: "Space" } });
		expect(ui.secondButton.hidden).toBe(false);
		expect(ui.secondButton.textContent).toBe(TEXT.descend);
		expect(text("prompt-second")).toBe("Space" + TEXT.descend);
		ui.setControls({ main: null, second: null });
		expect(ui.secondButton.hidden).toBe(true);
		expect(shown("prompt-second")).toBe(false);
	});

	it("keeps what the player sees when told the same thing twice", () => {
		const ui = new Ui();
		const controls = { main: { label: TEXT.talk, key: "Space" }, second: null };
		ui.setControls(controls);
		ui.mainButton.textContent = "手で書き換えた";
		ui.setControls({ ...controls });
		expect(ui.mainButton.textContent).toBe("手で書き換えた");
	});
});

describe("the target", () => {
	usePage();

	it("shows the monster's name and health above it", () => {
		const ui = dungeonUi();
		ui.setTarget({ name: "スライム", hp: 6, maxHp: 12 }, 120, 300);
		expect(shown("target")).toBe(true);
		expect(text("target-name")).toBe("スライム");
		expect(text("target-hp")).toBe("(HP 6 / 12)");
		const target = byId("target", HTMLElement);
		expect(target.style.left).toBe("120px");
		expect(target.style.top).toBe("300px");
		expect(target.querySelector<HTMLElement>(".ui-gauge-fill")?.style.width).toBe("50%");
	});

	it("follows the health down and keeps the label below the status bar", () => {
		const ui = dungeonUi();
		const stats = byId("stats", HTMLElement);
		ui.setTarget({ name: "スライム", hp: 12, maxHp: 12 }, 50, -100);
		// 状態の表示の下端より上には上がらない。
		const top = Number(byId("target", HTMLElement).style.top.replace("px", ""));
		expect(top).toBeGreaterThanOrEqual(stats.offsetTop + stats.offsetHeight);
		ui.setTarget({ name: "スライム", hp: 12, maxHp: 12 }, 50, 1000);
		expect(byId("target", HTMLElement).style.top).toBe("1000px");
		ui.setTarget({ name: "スライム", hp: 3, maxHp: 12 }, 50, -100);
		expect(text("target-hp")).toBe("(HP 3 / 12)");
		expect(byId("target", HTMLElement).querySelector<HTMLElement>(".ui-gauge-fill")?.style.width).toBe("25%");
	});

	it("hides again when there is no target", () => {
		const ui = dungeonUi();
		ui.setTarget({ name: "スライム", hp: 12, maxHp: 12 });
		ui.setTarget(null);
		expect(shown("target")).toBe(false);
	});
});

describe("the floating numbers", () => {
	usePage();

	it("drifts a number up from a point and removes it afterwards", () => {
		vi.useFakeTimers();
		try {
			const ui = dungeonUi();
			ui.float(40, 80, "-5", "hit");
			ui.float(60, 90, "+9", "heal");
			const floaters = [...byId("floaters", HTMLElement).children];
			expect(floaters.map((label) => label.textContent)).toEqual(["-5", "+9"]);
			expect(floaters.map((label) => label.className)).toEqual(["is-hit", "is-heal"]);
			expect(floaters[0]?.getAttribute("style")).toContain("left: 40px");
			expect(floaters[0]?.getAttribute("style")).toContain("top: 80px");
			vi.advanceTimersByTime(900);
			expect(byId("floaters", HTMLElement).children).toHaveLength(0);
		} finally {
			vi.useRealTimers();
		}
	});

	it("marks damage taken by the hero", () => {
		const ui = dungeonUi();
		ui.float(0, 0, "-3", "hurt");
		expect(byId("floaters", HTMLElement).firstElementChild?.className).toBe("is-hurt");
	});
});

describe("looking up the page", () => {
	usePage();

	it("explains which element is missing or of the wrong kind", () => {
		byId("stats", HTMLElement).remove();
		expect(() => new Ui()).toThrow("#stats");
	});
});

describe("the hero's spot", () => {
	usePage();

	it("is written on the body with two decimals for end-to-end tests to read", () => {
		const ui = new Ui();
		ui.setPlayerSpot(12.3456, 7);
		expect(document.body.dataset["playerX"]).toBe("12.35");
		expect(document.body.dataset["playerZ"]).toBe("7.00");
	});

	it("follows the hero as they move", () => {
		const ui = new Ui();
		ui.setPlayerSpot(1.5, 2.5);
		ui.setPlayerSpot(1.5, 3.25);
		expect(document.body.dataset["playerX"]).toBe("1.50");
		expect(document.body.dataset["playerZ"]).toBe("3.25");
	});
});
