import { EDIT_TEXT } from "./game/content.ts";
import type { Addition, EditRow, PlanEdit } from "./game/planEdit.ts";
import { element } from "./ui.ts";

// The screen where the cards of a plan are put right. What a press does to the plan is up to planEdit.ts.

const ADDITIONS: readonly Addition[] = ["repeat", "if"];

interface Session {
	edit: PlanEdit;
	/** Told once the player is through. `keep`: whether the plan is to be as it is now. */
	onDone: (keep: boolean) => void;
}

function button(id: string, label: string, onPress: () => void): HTMLButtonElement {
	const found = element(id, HTMLButtonElement);
	if (label !== "") found.textContent = label;
	found.addEventListener("click", onPress);
	return found;
}

export class PlanEditor {
	private readonly box = element("plan-edit", HTMLElement);
	private readonly tools = element("plan-edit-tools", HTMLElement);
	private readonly title = element("plan-edit-title", HTMLElement);
	private readonly size = element("plan-edit-size", HTMLElement);
	private readonly rows = element("plan-edit-rows", HTMLOListElement);
	private readonly hint = element("plan-edit-hint", HTMLElement);
	private readonly additions = element("plan-edit-new", HTMLElement);
	private readonly cardTools = element("plan-edit-card", HTMLElement);
	private readonly amount = element("plan-edit-amount", HTMLElement);
	private readonly newCards = new Map<Addition, HTMLButtonElement>();
	private readonly less = this.tool("plan-edit-less", "", (edit) => {
		edit.changeAmount(-1);
	});
	private readonly more = this.tool("plan-edit-more", "", (edit) => {
		edit.changeAmount(1);
	});
	private readonly question = this.tool("plan-edit-question", EDIT_TEXT.question, (edit) => {
		edit.changeQuestion();
	});
	private readonly place = this.tool("plan-edit-place", EDIT_TEXT.place, (edit) => {
		edit.changePlace();
	});
	private readonly undo = this.tool("plan-edit-undo", EDIT_TEXT.undo, (edit) => {
		edit.undo();
	});
	private readonly keep = button("plan-edit-keep", EDIT_TEXT.keep, () => {
		this.close(true);
	});
	private session: Session | null = null;

	constructor() {
		this.tool("plan-edit-remove", EDIT_TEXT.remove, (edit) => {
			edit.remove();
		});
		button("plan-edit-cancel", EDIT_TEXT.cancel, () => {
			this.close(false);
		});
		this.less.setAttribute("aria-label", EDIT_TEXT.less);
		this.more.setAttribute("aria-label", EDIT_TEXT.more);
		for (const kind of ADDITIONS) {
			const add = document.createElement("button");
			add.type = "button";
			add.className = "ui-btn";
			add.textContent = EDIT_TEXT.add[kind];
			add.addEventListener("click", () => {
				this.act((edit) => {
					edit.add(kind);
				});
			});
			this.newCards.set(kind, add);
			this.additions.append(add);
		}
		window.addEventListener("keydown", (event) => {
			if (event.key === "Escape") this.close(false);
		});
	}

	get isOpen(): boolean {
		return this.session !== null;
	}

	/** Opens a plan. `title`: whose it is. */
	open(title: string, edit: PlanEdit, onDone: Session["onDone"]) {
		this.session = { edit, onDone };
		this.title.textContent = title;
		this.box.hidden = false;
		// What else is on the screen makes room (see style.css).
		document.body.classList.add("is-editing");
		this.show();
		this.rows.scrollTop = 0;
		this.buttonsIn(this.rows)[0]?.focus({ preventScroll: true });
	}

	/** With the arrow keys: up and down go along the cards, or along the places where one can be put; left and right go along the buttons. */
	moveFocus(x: number, z: number) {
		const all = this.buttonsIn(z === 0 ? this.tools : this.rows);
		const at = all.findIndex((one) => one === document.activeElement);
		const next = at === -1 ? 0 : (at + Math.sign(z === 0 ? x : z) + all.length) % all.length;
		all[next]?.focus();
	}

	/** Presses what the arrow keys have gone to. */
	pressFocused() {
		const focused = this.focused();
		if (focused === null) this.buttonsIn(this.rows)[0]?.focus({ preventScroll: true });
		else focused.click();
	}

	/** The button the keyboard is at, unless it has gone away or cannot be pressed any more. */
	private focused(): HTMLButtonElement | null {
		const { activeElement: at } = document;
		if (!(at instanceof HTMLButtonElement) || !this.box.contains(at)) return null;
		return at.disabled || !at.checkVisibility() ? null : at;
	}

	private close(keep: boolean) {
		const { session } = this;
		if (session === null) return;
		this.session = null;
		this.box.hidden = true;
		document.body.classList.remove("is-editing");
		session.onDone(keep);
	}

	/** A button that changes something about the plan, or about the card in hand. */
	private tool(id: string, label: string, change: (edit: PlanEdit) => void): HTMLButtonElement {
		return button(id, label, () => {
			this.act(change);
		});
	}

	/**
	 * Does something to the plan, and shows what has become of it. `pressed`: the row it began with,
	 * or else it is about the card in hand. That row stays where it is on the screen, though places
	 * for a card come and go around it; when it is gone, the one that has taken its place does.
	 */
	private act(change: (edit: PlanEdit) => void, pressed: HTMLElement | null = null) {
		if (this.session === null) return;
		const before = pressed ?? this.rows.querySelector<HTMLElement>(".is-picked");
		const top = before === null ? null : before.offsetTop - this.rows.scrollTop;
		const key = before?.dataset["key"];
		change(this.session.edit);
		this.show();
		const after =
			this.rows.querySelector<HTMLElement>(".is-picked, .is-fresh") ??
			this.buttonsIn(this.rows).find((one) => one.dataset["key"] === key);
		if (after !== undefined && top !== null) this.rows.scrollTop = after.offsetTop - top;
		if (this.focused() === null) (after ?? this.buttonsIn(this.rows)[0])?.focus({ preventScroll: true });
	}

	private show() {
		if (this.session === null) return;
		const { edit } = this.session;
		const { tools, adding } = edit;
		const rows = edit.rows;
		this.size.textContent = EDIT_TEXT.size(edit.size, edit.limit);
		this.hint.textContent = edit.hint;
		this.rows.classList.toggle(
			"is-placing",
			rows.some(({ kind }) => kind === "slot"),
		);
		this.rows.replaceChildren(...rows.map((row) => this.lineFor(row)));
		for (const [kind, add] of this.newCards) {
			add.disabled = !edit.canAdd;
			add.setAttribute("aria-pressed", `${adding === kind}`);
		}
		this.additions.hidden = tools !== null;
		this.cardTools.hidden = tools === null;
		const amount = tools?.amount ?? null;
		for (const part of [this.less, this.amount, this.more]) part.hidden = amount === null;
		this.amount.textContent = amount?.text ?? "";
		this.less.disabled = amount?.less !== true;
		this.more.disabled = amount?.more !== true;
		this.question.hidden = tools?.question !== true;
		this.place.hidden = tools?.place !== true;
		this.undo.disabled = !edit.canUndo;
		this.keep.disabled = edit.size === 0;
	}

	private lineFor({ key, kind, look, text, depth, picked, fresh }: EditRow): HTMLElement {
		const line = document.createElement("li");
		line.style.setProperty("--depth", `${depth}`);
		if (kind === "note") {
			line.className = "is-note";
			line.textContent = text;
			return line;
		}
		const press = document.createElement("button");
		press.type = "button";
		press.dataset["key"] = key;
		press.textContent = text;
		press.className = kind === "slot" ? "is-slot" : `is-${look}`;
		press.classList.toggle("is-picked", picked);
		press.classList.toggle("is-fresh", fresh);
		if (kind === "card") press.setAttribute("aria-pressed", `${picked}`);
		press.addEventListener("click", () => {
			this.act((edit) => {
				edit.press(key);
			}, press);
		});
		line.append(press);
		return line;
	}

	/** The buttons that can be pressed now. */
	private buttonsIn(part: HTMLElement): HTMLButtonElement[] {
		return [...part.querySelectorAll("button")].filter((one) => !one.disabled && one.checkVisibility());
	}
}
