import { describe, expect, it } from "vitest";
import { playRun, type RunReport } from "../src/client/game/dungeon/autoplay.ts";
import { formatSummary, summarize } from "../src/client/game/dungeon/autoplayStats.ts";
import { DUNGEON } from "../src/client/game/dungeon/content.ts";
import { forEachSeed } from "./seeds.ts";

function report(
	seed: number,
	outcome: RunReport["outcome"],
	fields: Partial<RunReport> = {},
	floorTurns = [seed * 10],
): RunReport {
	return {
		seed,
		outcome,
		leave: null,
		death: null,
		diedInDark: false,
		lightRanOut: false,
		gold: 0,
		hp: 0,
		bag: { potion: 0, bread: 0, torch: 0, recall: 0 },
		anomaly: null,
		...fields,
		deepestFloor: floorTurns.length,
		turns: floorTurns.reduce((sum, turns) => sum + turns, 0),
		floors: floorTurns.map((turns, index) => ({
			floor: index + 1,
			turns,
			passed: index + 1 < floorTurns.length || fields.leave === "gate",
		})),
	};
}

const reports = [
	report(
		1,
		"cleared",
		{ leave: "gate", bag: { potion: 2, bread: 1, torch: 0, recall: 1 } },
		Array.from({ length: DUNGEON.floors }, () => 1),
	),
	report(2, "escaped", { leave: "gate" }, [4, 4, 4, 4, 4]),
	report(3, "escaped", { leave: "recall", lightRanOut: true }, [20, 10]),
	report(4, "escaped", { leave: "exit" }),
	report(5, "dead", { death: { type: "hunger" }, diedInDark: true, lightRanOut: true }),
	report(6, "dead", { death: { type: "mob", kind: "goblin" } }, [30, 30]),
	report(7, "dead", { death: { type: "mob", kind: "bat" } }),
	report(8, "dead", { death: { type: "mob", kind: "slime" }, bag: { potion: 0, bread: 3, torch: 6, recall: 0 } }),
	report(9, "dead", { death: { type: "mob", kind: "slime" } }),
	report(10, "dead", { death: { type: "mob", kind: "slime" } }, [50, 50]),
	report(11, "anomaly", {
		anomaly: { type: "invariant", floor: 1, turn: 110, detail: "HP が範囲外" },
		bag: { potion: 99, bread: 99, torch: 99, recall: 99 },
	}),
	report(12, "anomaly", { anomaly: { type: "exception", floor: 1, turn: 120, detail: "A | <B>\nC" } }),
];

describe("自動プレイの集計", () => {
	it("結果・帰還方法・灯り・手数・道具・異常を数える", () => {
		const summary = summarize(reports);
		expect(summary.runs).toBe(12);
		expect(summary.outcomes).toEqual({ cleared: 1, escaped: 3, dead: 6, anomaly: 2 });
		expect(summary.leaves).toEqual({ gate: 2, recall: 1, exit: 1 });
		expect(summary.lightRanOut).toBe(2);
		expect(summary.diedInDark).toBe(1);
		expect(summary.turns).toEqual({ average: 65, median: 65, min: 10, max: 120 });
		expect(summary.leftovers).toEqual({
			survived: { potion: 0.5, bread: 0.25, torch: 0, recall: 0.25 },
			dead: { potion: 0, bread: 0.5, torch: 1, recall: 0 },
		});
		expect(summary.anomalies).toEqual([
			{ seed: 11, type: "invariant", floor: 1, turn: 110, detail: "HP が範囲外" },
			{ seed: 12, type: "exception", floor: 1, turn: 120, detail: "A | <B>\nC" },
		]);
	});

	it("階の手数と倒れた原因を集計し、同数なら定義の順に並べる", () => {
		const { floors, deaths } = summarize(reports);
		expect(floors).toHaveLength(DUNGEON.floors);
		expect(floors.slice(0, 2)).toEqual([
			{ floor: 1, reached: 12, passed: 5, averageTurns: 665 / 12 },
			{ floor: 2, reached: 5, passed: 2, averageTurns: 19 },
		]);
		expect(floors.at(-1)).toEqual({ floor: DUNGEON.floors, reached: 1, passed: 1, averageTurns: 1 });
		expect(deaths).toEqual([
			{ cause: { type: "mob", kind: "slime" }, count: 3, byFloor: { 1: 2, 2: 1 } },
			{ cause: { type: "mob", kind: "bat" }, count: 1, byFloor: { 1: 1 } },
			{ cause: { type: "mob", kind: "goblin" }, count: 1, byFloor: { 2: 1 } },
			{ cause: { type: "hunger" }, count: 1, byFloor: { 1: 1 } },
		]);
	});

	it("奇数回では手数を小さい順に並べた真ん中が中央値になる", () => {
		const summary = summarize([report(9, "escaped"), report(1, "escaped"), report(2, "escaped")]);
		expect(summary.turns.median).toBe(20);
	});

	it("空の集計では手数・割合が 0 になり、道具の平均がない", () => {
		const summary = summarize([]);
		expect(summary.runs).toBe(0);
		expect(summary.turns).toEqual({ average: 0, median: 0, min: 0, max: 0 });
		expect(summary.leftovers).toEqual({ survived: null, dead: null });
		expect(summary.floors).toEqual(
			Array.from({ length: DUNGEON.floors }, (_, index) => ({
				floor: index + 1,
				reached: 0,
				passed: 0,
				averageTurns: 0,
			})),
		);
		const markdown = formatSummary(summary, "空の集計");
		expect(markdown).toContain("| 1 | 0 (0.0%) | 0 (0.0%) | 0.0% | 0.0 |");
		expect(markdown).toContain("| 帰還の巻物 | — | — |");
		expect(markdown).toContain("倒れた回はない");
		expect(markdown).toContain("異常なし");
	});

	it("Markdown に割合の分母が異なる列と各項目の行を出す", () => {
		const markdown = formatSummary(summarize(reports), "12 回の集計");
		expect(markdown).toContain("## 12 回の集計");
		expect(markdown).toContain("| 踏破 | 1 (8.3%) |");
		expect(markdown).toContain("| 帰還 | 3 (25.0%) |");
		expect(markdown).toContain("| ↳ 巻物 | 1 (8.3%) |");
		expect(markdown).toContain("| ↳ 門 | 1 (8.3%) |");
		expect(markdown).toContain("| ↳ 入口 | 1 (8.3%) |");
		expect(markdown).toContain("| 倒れた | 6 (50.0%) |");
		expect(markdown).toContain("| 異常 | 2 (16.7%) |");
		expect(markdown).toContain("| 2 | 5 (41.7%) | 2 (16.7%) | 40.0% | 19.0 |");
		expect(markdown).toContain("| スライム | 3 | 50.0% | 1 階 |");
		expect(markdown).toContain("| 空腹 | 1 | 16.7% | 1 階 |");
		expect(markdown).toContain("灯りが切れた回数 2");
		expect(markdown).toContain("灯りが切れた状態で倒れた回数 1");
		expect(markdown).toContain("| 65.0 | 65 | 10 | 120 |");
		expect(markdown).toContain("| 回復薬 | 0.5 | 0.0 |");
		expect(markdown).toContain("| 11 | invariant | HP が範囲外 |");
		expect(markdown).toContain("| 12 | exception | A &#124; &lt;B&gt;<br>C |");
	});

	it("実際に遊んだ回の内訳は全体と一致し、階が深くなるにつれて到達回数は増えない", () => {
		const played: RunReport[] = [];
		forEachSeed(10, (seed) => {
			played.push(playRun(seed));
		});
		const summary = summarize(played);
		expect(summary.floors[0]?.reached).toBe(summary.runs);
		expect(Object.values(summary.outcomes).reduce((total, count) => total + count, 0)).toBe(summary.runs);
		expect(Object.values(summary.leaves).reduce((total, count) => total + count, 0)).toBe(
			summary.outcomes.cleared + summary.outcomes.escaped,
		);
		const reached = summary.floors.map((floor) => floor.reached);
		expect(reached).toEqual(reached.toSorted((a, b) => b - a));
		expect(summary.deaths.reduce((total, { count }) => total + count, 0)).toBe(summary.outcomes.dead);
	});
});
