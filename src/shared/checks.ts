// Small checks to put the shape of a save together from. A check returns the value as it should be
// (what it does not know is dropped), or REFUSED when the value has another shape.

export const REFUSED: unique symbol = Symbol("refused");
export type Check<T> = (value: unknown) => T | typeof REFUSED;

export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function number(min: number, max: number): Check<number> {
	return (value) => (typeof value === "number" && value >= min && value <= max ? value : REFUSED);
}

export function whole(min: number, max: number): Check<number> {
	return (value) => (Number.isInteger(value) ? number(min, max)(value) : REFUSED);
}

export const flag: Check<boolean> = (value) => (typeof value === "boolean" ? value : REFUSED);

export function text(pattern: RegExp): Check<string> {
	return (value) => (typeof value === "string" && pattern.test(value) ? value : REFUSED);
}

/** What the game looks something up by: a kind of building, goods, a resident. Only its form is checked. */
export const id = text(/^[a-zA-Z][a-zA-Z0-9-]{0,39}$/u);
export const count = whole(0, 1_000_000_000);
/** Which tile along one side of the map. No map is larger than this. */
export const tileIndex = whole(0, 199);

export function oneOf<T extends string>(options: readonly T[]): Check<T> {
	return (value) => options.find((option) => option === value) ?? REFUSED;
}

export function nullable<T>(check: Check<T>): Check<T | null> {
	return (value) => (value === null ? null : check(value));
}

export function either<A, B>(first: Check<A>, second: Check<B>): Check<A | B> {
	return (value) => {
		const checked = first(value);
		return checked === REFUSED ? second(value) : checked;
	};
}

/** At most `max` entries, every one of which passes the check. */
export function list<T>(check: Check<T>, max: number): Check<T[]> {
	return (value) => {
		if (!Array.isArray(value) || value.length > max) return REFUSED;
		const entries: T[] = [];
		for (const entry of value) {
			const checked = check(entry);
			if (checked === REFUSED) return REFUSED;
			entries.push(checked);
		}
		return entries;
	};
}

/** An object used as a table: any number of ids, with the same kind of value for each. */
export function table<T>(check: Check<T>): Check<Record<string, T>> {
	return (value) => {
		if (!isRecord(value)) return REFUSED;
		const entries: [string, T][] = [];
		for (const [key, entry] of Object.entries(value)) {
			const checked = check(entry);
			if (id(key) === REFUSED || checked === REFUSED) return REFUSED;
			entries.push([key, checked]);
		}
		return Object.fromEntries(entries);
	};
}

/** An object with exactly these fields. Any others are dropped. */
export function object<T extends object>(checks: { readonly [Key in keyof T]: Check<T[Key]> }): Check<T> {
	return (value) => {
		if (!isRecord(value)) return REFUSED;
		const result: Partial<T> = {};
		for (const key in checks) {
			const checked = checks[key](value[key]);
			if (checked === REFUSED) return REFUSED;
			result[key] = checked;
		}
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 上の繰り返しが T の項目をすべて埋めている
		return result as T;
	};
}
