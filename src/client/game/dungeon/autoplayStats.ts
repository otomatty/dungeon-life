import type { Anomaly, DeathCause, Leave, RunReport } from "./autoplay.ts";
import { DUNGEON, ITEM_KINDS, ITEMS, MOBS, type ItemKind } from "./content.ts";

export interface FloorStats {
	floor: number;
	/** この階に着いた回数。 */
	reached: number;
	/** この階を抜けた回数。 */
	passed: number;
	/** この階で使った手数の平均。着いた回が 0 なら 0。 */
	averageTurns: number;
}

export interface DeathStats {
	cause: DeathCause;
	count: number;
	/** 階ごとの回数。 */
	byFloor: Record<number, number>;
}

export interface AutoplaySummary {
	runs: number;
	outcomes: Record<RunReport["outcome"], number>;
	leaves: Record<Leave, number>;
	/** 着いた回が 0 の階も含めた、すべての階。 */
	floors: FloorStats[];
	/** 回数の多い順。同数なら魔物は MOBS の並び順、空腹は最後。 */
	deaths: DeathStats[];
	turns: { average: number; median: number; min: number; max: number };
	/** 踏破・帰還した回と、倒れた回に分けた道具の平均。該当する回がなければ null。 */
	leftovers: { survived: Record<ItemKind, number> | null; dead: Record<ItemKind, number> | null };
	lightRanOut: number;
	diedInDark: number;
	anomalies: (Anomaly & { seed: number })[];
}

const DEATH_ORDER = [...Object.keys(MOBS), "hunger"];

function ratio(count: number, total: number): number {
	return total === 0 ? 0 : count / total;
}

function average(values: readonly number[]): number {
	return ratio(
		values.reduce((sum, value) => sum + value, 0),
		values.length,
	);
}

function averageBag(reports: readonly RunReport[]): Record<ItemKind, number> | null {
	if (reports.length === 0) return null;
	const bag: Record<ItemKind, number> = { potion: 0, bread: 0, torch: 0, recall: 0 };
	for (const kind of ITEM_KINDS) {
		bag[kind] = average(reports.map((report) => report.bag[kind]));
	}
	return bag;
}

export function summarize(reports: readonly RunReport[]): AutoplaySummary {
	const outcomes: AutoplaySummary["outcomes"] = { cleared: 0, escaped: 0, dead: 0, anomaly: 0 };
	const leaves: AutoplaySummary["leaves"] = { recall: 0, gate: 0, exit: 0 };
	const anomalies: AutoplaySummary["anomalies"] = [];
	const deaths = new Map<string, DeathStats>();
	const survived: RunReport[] = [];
	const dead: RunReport[] = [];
	let lightRanOut = 0;
	let diedInDark = 0;
	for (const report of reports) {
		outcomes[report.outcome] += 1;
		if (report.leave !== null) leaves[report.leave] += 1;
		if (report.anomaly !== null) anomalies.push({ ...report.anomaly, seed: report.seed });
		if (report.lightRanOut) lightRanOut += 1;
		if (report.diedInDark) diedInDark += 1;
		if (report.outcome === "cleared" || report.outcome === "escaped") survived.push(report);
		if (report.outcome === "dead") dead.push(report);
		const cause = report.death;
		if (cause !== null) {
			const key = cause.type === "mob" ? cause.kind : "hunger";
			let stats = deaths.get(key);
			if (stats === undefined) {
				stats = { cause, count: 0, byFloor: {} };
				deaths.set(key, stats);
			}
			const floor = report.deepestFloor;
			stats.count += 1;
			stats.byFloor[floor] = (stats.byFloor[floor] ?? 0) + 1;
		}
	}

	const records = Map.groupBy(
		reports.flatMap((report) => report.floors),
		(record) => record.floor,
	);
	const floors = Array.from({ length: DUNGEON.floors }, (_, index): FloorStats => {
		const floor = index + 1;
		const visits = records.get(floor) ?? [];
		return {
			floor,
			reached: visits.length,
			passed: visits.filter((record) => record.passed).length,
			averageTurns: average(visits.map((record) => record.turns)),
		};
	});

	const sortedTurns = reports.map((report) => report.turns).toSorted((a, b) => a - b);
	const [min = 0] = sortedTurns;
	const [max = 0] = sortedTurns.slice(-1);
	const middle = sortedTurns.slice(Math.floor((reports.length - 1) / 2), Math.floor(reports.length / 2) + 1);
	const rankedDeaths = [...deaths].toSorted(
		([a, first], [b, second]) => second.count - first.count || DEATH_ORDER.indexOf(a) - DEATH_ORDER.indexOf(b),
	);

	return {
		runs: reports.length,
		outcomes,
		leaves,
		floors,
		deaths: rankedDeaths.map(([, stats]) => stats),
		turns: { average: average(sortedTurns), median: average(middle), min, max },
		leftovers: { survived: averageBag(survived), dead: averageBag(dead) },
		lightRanOut,
		diedInDark,
		anomalies,
	};
}

function table(header: string[], rows: (string | number)[][]): string {
	return [header, header.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`).join("\n");
}

function percent(count: number, total: number): string {
	return `${(Math.round(ratio(count * 1000, total)) / 10).toFixed(1)}%`;
}

function countAndPercent(count: number, total: number): string {
	return `${count} (${percent(count, total)})`;
}

function mostDeathsOn(byFloor: DeathStats["byFloor"]): string {
	const [floor] = Object.entries(byFloor).reduce((most, entry) => (entry[1] > most[1] ? entry : most), ["", 0]);
	return `${floor} 階`;
}

function itemAverage(bag: Record<ItemKind, number> | null, kind: ItemKind): string {
	return bag === null ? "—" : bag[kind].toFixed(1);
}

function detailCell(detail: string): string {
	return detail
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll("\\", "&#92;")
		.replaceAll("|", "&#124;")
		.replaceAll(/\r\n|[\r\n\u2028\u2029]/gu, "<br>");
}

/** 人が読む集計(日本語の Markdown)。title は見出しに使う。 */
export function formatSummary(summary: AutoplaySummary, title: string): string {
	const { runs, outcomes, leaves, floors, deaths, turns, leftovers, anomalies } = summary;
	// 門は踏破にも使うので、帰還の内訳から踏破の回数を引く。
	const results = table(
		["結果", "回数 (全体に対する割合)"],
		[
			["踏破", countAndPercent(outcomes.cleared, runs)],
			["帰還", countAndPercent(outcomes.escaped, runs)],
			["↳ 巻物", countAndPercent(leaves.recall, runs)],
			["↳ 門", countAndPercent(leaves.gate - outcomes.cleared, runs)],
			["↳ 入口", countAndPercent(leaves.exit, runs)],
			["倒れた", countAndPercent(outcomes.dead, runs)],
			["異常", countAndPercent(outcomes.anomaly, runs)],
		],
	);
	const floorTable = table(
		["階", "着いた (到達率)", "抜けた (踏破率)", "着いたうち抜けた割合", "平均の手数"],
		floors.map(({ floor, reached, passed, averageTurns }) => [
			floor,
			countAndPercent(reached, runs),
			countAndPercent(passed, runs),
			percent(passed, reached),
			averageTurns.toFixed(1),
		]),
	);
	const deathTable =
		outcomes.dead === 0
			? "倒れた回はない"
			: table(
					["原因", "回数", "倒れた回に対する割合", "いちばん多い階"],
					deaths.map(({ cause, count, byFloor }) => [
						cause.type === "mob" ? MOBS[cause.kind].name : "空腹",
						count,
						percent(count, outcomes.dead),
						mostDeathsOn(byFloor),
					]),
				);
	const anomalyTable =
		anomalies.length === 0
			? "異常なし"
			: table(
					["種", "種類", "詳細"],
					anomalies.map(({ seed, type, detail }) => [seed, type, detailCell(detail)]),
				);

	return [
		`## ${title}`,
		`全 ${runs} 回`,
		results,
		"### 階ごとの集計",
		floorTable,
		"### 倒れた原因",
		deathTable,
		"### 灯り",
		`- 灯りが切れた回数 ${summary.lightRanOut}\n- 灯りが切れた状態で倒れた回数 ${summary.diedInDark}`,
		"### 手数",
		table(["平均", "中央値", "最小", "最大"], [[turns.average.toFixed(1), turns.median, turns.min, turns.max]]),
		"### 残った道具の平均",
		table(
			["道具", "生きて出た回", "倒れた回"],
			ITEM_KINDS.map((kind) => [
				ITEMS[kind].name,
				itemAverage(leftovers.survived, kind),
				itemAverage(leftovers.dead, kind),
			]),
		),
		"### 異常",
		anomalyTable,
	].join("\n\n");
}
