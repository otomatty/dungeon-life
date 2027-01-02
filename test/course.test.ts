import { describe, expect, it } from "vitest";
import type { Card } from "../src/client/game/cards.ts";
import { Course } from "../src/client/game/course.ts";
import type { Mark, Question } from "../src/shared/plan.ts";

/** 名前だけで見分ける作業の札。 */
const job = (item: string): Card => ({ do: "put", item, count: null, at: { building: "yard" } });
const repeat = (times: number | null, ...steps: Card[]): Card => ({ do: "repeat", times, steps });
const when = (count: number): Question => ({ is: "atLeast", building: "yard", item: "grass", count });
const ifSo = (count: number, steps: Card[], otherwise: Card[] = []): Card => ({
	do: "if",
	when: when(count),
	steps,
	otherwise,
});
const mark = (step: number, round = 0, otherwise = false): Mark => ({ step, round, otherwise });

/** 置き場に `stock` あるときの答え。 */
const withStock = (stock: number) => (question: Question) => question.is === "atLeast" && stock >= question.count;
const never = withStock(0);

/** いる札の名前。作業が見つからなければ、その理由。 */
function seek(course: Course, isSo = never): string {
	const found = course.seek(isSo);
	return typeof found === "string" ? found : found.item;
}
/** `turns` 回、札をこなして進む。`fruitful` は、何かできたかどうか。 */
function walk(course: Course, turns: number, fruitful = true, isSo = never): string[] {
	return Array.from({ length: turns }, () => {
		const at = seek(course, isSo);
		if (fruitful && at !== "ended" && at !== "idle") course.credit(1);
		if (at !== "idle") course.pass();
		return at;
	});
}

describe("the way through a plan", () => {
	it("goes from card to card, and ends after the last", () => {
		const course = new Course([job("a"), job("b")]);
		expect(course.ended).toBe(false);
		expect([seek(course), seek(course)], "stays there until the card is done").toEqual(["a", "a"]);
		course.credit(2);
		expect(course.done).toBe(2);
		course.pass();
		expect(course.done).toBe(0);
		expect(walk(course, 1)).toEqual(["b"]);
		expect(course.ended).toBe(true);
		expect(course.card).toBeNull();
		expect(course.fruitful).toBe(true);
	});

	it("is nothing at all when there are no cards", () => {
		const course = new Course([]);
		expect(course.ended).toBe(true);
		expect(seek(course)).toBe("ended");
		expect(course.fruitful).toBe(false);
	});

	it("goes around for ever", () => {
		const course = new Course([job("a"), repeat(null, job("b"), job("c")), job("d")]);
		expect(walk(course, 7)).toEqual(["a", "b", "c", "b", "c", "b", "c"]);
	});

	it("goes around as often as the card says, and then on to the next", () => {
		const course = new Course([repeat(3, job("a")), repeat(0, job("b")), job("c")]);
		expect(walk(course, 4)).toEqual(["a", "a", "a", "c"]);
		expect(seek(course)).toBe("ended");
	});

	it("does not go around again when it got them nothing", () => {
		const course = new Course([repeat(1_000_000_000, job("a"), job("b")), job("c")]);
		expect(walk(course, 3, false)).toEqual(["a", "b", "c"]);
		expect(course.fruitful).toBe(false);
	});

	it("is idle once all there is to do for ever got them nothing, and begins anew then", () => {
		const course = new Course([repeat(null, job("a"), job("b"))]);
		// 1 周目は、a で仕事ができた。
		expect(walk(course, 1)).toEqual(["a"]);
		expect(walk(course, 4, false)).toEqual(["b", "a", "b", "idle"]);
		expect(walk(course, 3, false)).toEqual(["a", "b", "idle"]);
		expect(course.ended).toBe(false);
	});

	it.each([
		["nothing", [repeat(null)]],
		["a question that is never so", [repeat(null, ifSo(1, [job("a")]))]],
		["circles that hold nothing", [repeat(9, repeat(9, repeat(9)), ifSo(1, [], [repeat(null, repeat(5))]))]],
	])("comes to rest when it goes around %s", (_name, cards) => {
		const course = new Course(cards);
		expect([seek(course), seek(course)]).toEqual(["idle", "idle"]);
	});

	it("does what stands inside of an if only when it is so, and what it says otherwise when not", () => {
		const cards = [ifSo(10, [job("a"), job("b")], [job("c")]), ifSo(10, [job("d")]), job("e")];
		expect(walk(new Course(cards), 3, true, withStock(10))).toEqual(["a", "b", "d"]);
		expect(walk(new Course(cards), 2, true, withStock(9))).toEqual(["c", "e"]);
	});

	it("asks again every time around", () => {
		const course = new Course([repeat(null, job("a"), ifSo(10, [job("b")]))]);
		expect(walk(course, 2)).toEqual(["a", "a"]);
		expect(walk(course, 2, true, withStock(10))).toEqual(["b", "a"]);
	});
});

describe("someone who cannot go on inside of an if", () => {
	const cards = [repeat(null, job("a"), ifSo(10, [job("b"), job("c")], [job("d")]))];
	const inside = () => {
		const course = new Course(cards);
		expect(walk(course, 1)).toEqual(["a"]);
		expect(seek(course, withStock(10))).toBe("b");
		return course;
	};

	it("leaves it when it is no longer so", () => {
		const course = inside();
		expect(course.reconsider(withStock(10)), "still so").toBe(false);
		expect(seek(course, never), "on their own they stay").toBe("b");
		expect(course.reconsider(withStock(3))).toBe(true);
		expect(seek(course, withStock(3))).toBe("d");
		expect(course.reconsider(withStock(3)), "only once").toBe(false);
		expect(course.reconsider(withStock(10))).toBe(true);
		expect(seek(course, withStock(10))).toBe("b");
	});

	it("brings it to an end once they have begun with it", () => {
		const course = inside();
		course.credit(10);
		course.pass();
		expect(seek(course)).toBe("c");
		expect(course.reconsider(never)).toBe(false);
		expect(seek(course)).toBe("c");
	});
});

describe("a place in a plan that comes from a save", () => {
	const cards = [job("a"), repeat(3, job("b"), ifSo(10, [job("c")], [job("d"), job("e")])), job("f")];

	it("is where they were", () => {
		const course = new Course(cards, { marks: [mark(1), mark(1, 2), mark(1, 0, true)], done: 4 });
		expect(course.card).toEqual(job("e"));
		expect(course.done).toBe(4);
		expect(course.draw()).toEqual({ marks: [mark(1), mark(1, 2), mark(1, 0, true)], done: 4 });
		// 3 周目の途中なので、終わったら次の札へ進む。
		expect(walk(course, 2)).toEqual(["e", "f"]);
		expect(seek(course)).toBe("ended");
		expect(course.fruitful).toBe(true);
	});

	it("is the same after every step, whether or not the game was left there", () => {
		let broken = new Course(cards);
		const through = new Course(cards);
		for (let turn = 0; turn < 12; turn++) {
			expect(walk(broken, 1)).toEqual(walk(through, 1));
			expect(broken.draw()).toEqual(through.draw());
			broken = new Course(cards, broken.draw());
		}
		expect(through.ended).toBe(true);
	});

	it("is the question itself while they have got nothing done inside of an if", () => {
		const course = new Course([job("a"), ifSo(10, [job("b"), job("c")], [job("d")])]);
		walk(course, 1);
		expect(walk(course, 1, false, withStock(10)), "b is passed over").toEqual(["b"]);
		expect(seek(course, withStock(10))).toBe("c");
		expect(course.draw()).toEqual({ marks: [mark(1)], done: 0 });
		course.credit(1);
		expect(course.draw()).toEqual({ marks: [mark(1), mark(1)], done: 1 });
		course.pass();
		expect(course.draw()).toEqual({ marks: [mark(1), mark(2)], done: 0 });
	});

	it("is the first card of the round in which they have got nothing done yet", () => {
		const plan = [repeat(5, job("a"), job("b"))];
		const course = new Course(plan);
		walk(course, 2);
		walk(course, 1, false);
		expect(seek(course)).toBe("b");
		expect(course.draw()).toEqual({ marks: [mark(0), mark(0, 1)], done: 0 });
		// 読み直しても、空振りの 1 周で抜ける。
		const again = new Course(plan, course.draw());
		expect(walk(again, 2, false)).toEqual(["a", "b"]);
		expect(seek(again)).toBe("ended");
		expect(again.fruitful, "the round before got them something").toBe(true);
	});

	it("still lies inside of an if in which they went around for ever and got something done", () => {
		const plan = [ifSo(10, [repeat(null, job("a"))])];
		const course = new Course(plan);
		walk(course, 1, true, withStock(10));
		expect(seek(course, withStock(10))).toBe("a");
		for (const now of [course, new Course(plan, course.draw())]) {
			expect(now.draw()).toEqual({ marks: [mark(0), mark(0), mark(0, 1)], done: 0 });
			expect(now.reconsider(never)).toBe(false);
			expect(seek(now)).toBe("a");
		}
	});

	it("leads on to the same work, whatever they passed over on the way", () => {
		const inner = ifSo(10, [job("no"), job("b"), repeat(2, job("no"), job("c"))], [job("no"), job("d")]);
		const plans = [
			[job("no"), repeat(3, job("no"), inner, job("no")), job("e")],
			[repeat(2, repeat(3, job("no"), job("a")), ifSo(20, [job("b")], [repeat(9, job("no"))])), inner],
			[repeat(null, inner, ifSo(20, [job("no")]), job("no"), repeat(4, job("no")))],
			[ifSo(20, [], [repeat(null, job("no"), ifSo(10, [job("no")]))])],
		];
		for (const plan of plans) {
			for (const isSo of [never, withStock(10), withStock(20)]) {
				const [through, broken] = [false, true].map((leaves) => {
					let course = new Course(plan);
					return Array.from({ length: 25 }, () => {
						let at = seek(course, isSo);
						for (; at === "no"; at = seek(course, isSo)) course.pass();
						if (leaves) course = new Course(plan, course.draw());
						if (at === "ended" || at === "idle") return `${at} ${course.fruitful}`;
						while (seek(course, isSo) === "no") course.pass();
						course.credit(1);
						if (leaves) course = new Course(plan, course.draw());
						course.pass();
						return at;
					});
				});
				expect(broken).toEqual(through);
			}
		}
	});

	it.each([
		["no mark", []],
		["a card the plan does not have", [mark(4)]],
		["a card that is not inside of the other", [mark(1), mark(3)]],
		["the inside of a piece of work", [mark(0), mark(0)]],
		["the inside of what comes after the last card", [mark(3), mark(0)]],
		["a repeat that does something otherwise", [mark(1), mark(0, 0, true)]],
	])("is the first card when it says %s", (_name, marks) => {
		const course = new Course(cards, { marks, done: 7 });
		expect(course.draw()).toEqual({ marks: [mark(0)], done: 0 });
		expect(seek(course)).toBe("a");
	});
});
