// カバレッジの結果を 2 つの区分の基準と照らし、下回ったら終了コード 1 で終わる。
// 使い方: bun scripts/check-coverage.ts

import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";

// 基準は 2026-12-10 に istanbul で測った値をもとにしている。
// 計算の基準は、測った値の小数点以下を切り捨てたもの。測った値は、文 948/953 (99.48%)、分岐 541/558 (96.95%)、関数 183/183 (100.00%)、行 791/792 (99.87%)。
// 描画と UI の基準は、測った値(文 1467/1885 (77.82%)、分岐 409/616 (66.40%)、関数 201/255 (78.82%)、行 1335/1722 (77.53%))より 2 ポイントほど低くしている。
// ブラウザと描画の環境(手元と CI)で、通る分岐がわずかに変わり得るため。基準は下げない。テストを足したら上げる。
const LOGIC_MINIMUM = {
	statements: 99,
	branches: 96,
	functions: 100,
	lines: 99,
};
const RENDERING_MINIMUM = {
	statements: 75,
	branches: 64,
	functions: 76,
	lines: 75,
};

// three.js や DOM に依存し、Workers のテストからは読み込めないファイル。これ以外の src/**/*.ts はすべて「計算」。
const RENDERING_FILES = [
	"src/client/cameraPanel.ts",
	"src/client/game/Actor.ts",
	"src/client/game/Game.ts",
	"src/client/game/art.ts",
	"src/client/game/dungeon/DungeonView.ts",
	"src/client/game/houses.ts",
	"src/client/game/input.ts",
	"src/client/game/lighting.ts",
	"src/client/game/post.ts",
	"src/client/game/props.ts",
	"src/client/game/spriteMesh.ts",
	"src/client/game/terrain.ts",
	"src/client/game/texture.ts",
	"src/client/main.ts",
	"src/client/screen.ts",
	"src/client/ui.ts",
];

const METRICS = ["statements", "branches", "functions", "lines"] as const;
const METRIC_LABEL = {
	statements: "文",
	branches: "分岐",
	functions: "関数",
	lines: "行",
};
const LOGIC_GROUP = "計算";
const RENDERING_GROUP = "描画と UI";
const LOWEST_LOGIC_FILES = 5;
const SUMMARY_PATH = "coverage/coverage-summary.json";

type Metric = (typeof METRICS)[number];

interface Count {
	covered: number;
	total: number;
}

type MetricCounts = Record<Metric, Count>;

interface MeasuredFile {
	path: string;
	counts: MetricCounts;
}

const root = resolve(import.meta.dirname, "..");
const renderingFiles = new Set(RENDERING_FILES);

function fail(message: string): never {
	console.error(message);
	process.exit(1);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWhole(value: unknown): value is number {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function parseCount(value: unknown, label: string): Count {
	if (!isRecord(value)) fail(`${SUMMARY_PATH} の形が違います。${label} がオブジェクトではありません。`);
	const total = value["total"];
	const covered = value["covered"];
	if (!isWhole(total)) fail(`${SUMMARY_PATH} の形が違います。${label} の total が 0 以上の整数ではありません。`);
	if (!isWhole(covered) || covered > total) {
		fail(`${SUMMARY_PATH} の形が違います。${label} の covered が 0 以上 total 以下の整数ではありません。`);
	}
	return { covered, total };
}

function parseFile(value: unknown, label: string): MetricCounts {
	if (!isRecord(value)) fail(`${SUMMARY_PATH} の形が違います。${label} がオブジェクトではありません。`);
	return {
		statements: parseCount(value["statements"], `${label} の文`),
		branches: parseCount(value["branches"], `${label} の分岐`),
		functions: parseCount(value["functions"], `${label} の関数`),
		lines: parseCount(value["lines"], `${label} の行`),
	};
}

function toRepoPath(key: string): string {
	const [withoutQuery] = key.split("?");
	if (withoutQuery === undefined || withoutQuery === "") fail(`${SUMMARY_PATH} に空のファイル名があります。`);
	const portable = relative(root, resolve(root, withoutQuery)).split(sep).join("/");
	if (portable === "" || portable === ".." || portable.startsWith("../")) {
		fail(`${SUMMARY_PATH} にリポジトリの外のファイルがあります: ${key}`);
	}
	return portable;
}

function readSummary(): Map<string, MetricCounts> {
	const summaryFile = resolve(root, SUMMARY_PATH);
	if (!existsSync(summaryFile)) {
		fail(`${SUMMARY_PATH} がありません。先に bun run test:coverage を実行してください。`);
	}
	let text: string;
	try {
		text = readFileSync(summaryFile, "utf8");
	} catch (error) {
		const detail = error instanceof Error ? error.message : "不明なエラー";
		fail(`${SUMMARY_PATH} を読めません。${detail}`);
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		const detail = error instanceof Error ? error.message : "不明なエラー";
		fail(`${SUMMARY_PATH} の JSON を読み取れません。${detail}`);
	}
	if (!isRecord(parsed)) fail(`${SUMMARY_PATH} の形が違います。オブジェクトではありません。`);
	if (!Object.hasOwn(parsed, "total")) fail(`${SUMMARY_PATH} の形が違います。total がありません。`);

	const files = new Map<string, MetricCounts>();
	for (const [key, entry] of Object.entries(parsed)) {
		const counts = parseFile(entry, key === "total" ? "total" : key);
		if (key === "total") continue;
		const repoPath = toRepoPath(key);
		if (!repoPath.startsWith("src/") || !repoPath.endsWith(".ts")) {
			fail(`${SUMMARY_PATH} に計測対象外のファイルがあります: ${repoPath}`);
		}
		if (files.has(repoPath)) fail(`${SUMMARY_PATH} に同じファイルが重なっています: ${repoPath}`);
		files.set(repoPath, counts);
	}
	return files;
}

function assertRenderingFiles(measured: ReadonlyMap<string, MetricCounts>): void {
	const missing = RENDERING_FILES.filter((file) => !existsSync(resolve(root, file)));
	if (missing.length > 0) {
		fail(`描画と UI の一覧にあるファイルがありません。消えたか、名前が変わっています。\n${missing.join("\n")}`);
	}
	const unmeasured = RENDERING_FILES.filter((file) => !measured.has(file));
	if (unmeasured.length > 0) {
		fail(`描画と UI の一覧にあるファイルがカバレッジに含まれていません。\n${unmeasured.join("\n")}`);
	}
}

function percentage(count: Count): number {
	if (count.total === 0) return 100;
	return (count.covered / count.total) * 100;
}

function formatCount(count: Count): string {
	return `${count.covered}/${count.total} ${percentage(count).toFixed(2)}%`;
}

function sumCounts(files: readonly MeasuredFile[]): MetricCounts {
	const sum: MetricCounts = {
		statements: { covered: 0, total: 0 },
		branches: { covered: 0, total: 0 },
		functions: { covered: 0, total: 0 },
		lines: { covered: 0, total: 0 },
	};
	for (const file of files) {
		for (const metric of METRICS) {
			const bucket = sum[metric];
			const part = file.counts[metric];
			bucket.covered += part.covered;
			bucket.total += part.total;
		}
	}
	return sum;
}

function compareFiles(left: MeasuredFile, right: MeasuredFile): number {
	for (const metric of METRICS) {
		const difference = percentage(left.counts[metric]) - percentage(right.counts[metric]);
		if (difference !== 0) return difference;
	}
	if (left.path < right.path) return -1;
	if (left.path > right.path) return 1;
	return 0;
}

function table(header: readonly string[], rows: readonly (readonly string[])[]): string {
	const head = `| ${header.join(" | ")} |`;
	const rule = `| ${header.map(() => "---").join(" | ")} |`;
	const body = rows.map((row) => `| ${row.join(" | ")} |`);
	return [head, rule, ...body].join("\n");
}

function countCells(counts: MetricCounts): string[] {
	const cells: string[] = [];
	for (const metric of METRICS) cells.push(formatCount(counts[metric]));
	return cells;
}

function metricHeader(first: string): string[] {
	const header = [first];
	for (const metric of METRICS) header.push(METRIC_LABEL[metric]);
	return header;
}

function groupWords(group: string): string {
	return group === RENDERING_GROUP ? `${group} ` : group;
}

function minimumText(group: string, minimum: Record<Metric, number>): string {
	const name = groupWords(group);
	const values: number[] = [];
	for (const metric of METRICS) values.push(minimum[metric]);
	if (values.every((value) => value === 0)) return `${name}はすべて 0%`;
	const parts: string[] = [];
	for (const metric of METRICS) parts.push(`${METRIC_LABEL[metric]} ${minimum[metric]}%`);
	return `${name}が${parts.join("、")}`;
}

function shortfalls(group: string, counts: MetricCounts, minimum: Record<Metric, number>): string[] {
	const messages: string[] = [];
	for (const metric of METRICS) {
		const count = counts[metric];
		const required = minimum[metric];
		if (percentage(count) < required) {
			const label = METRIC_LABEL[metric];
			const actual = percentage(count).toFixed(2);
			const name = groupWords(group);
			messages.push(
				`${name}の${label}が基準を下回っています。必要: ${required}%、実際: ${actual}% (${count.covered}/${count.total})`,
			);
		}
	}
	return messages;
}

function buildReport(measured: ReadonlyMap<string, MetricCounts>): { markdown: string; failed: boolean } {
	const logic: MeasuredFile[] = [];
	const rendering: MeasuredFile[] = [];
	for (const [path, counts] of measured) {
		const file = { path, counts };
		if (renderingFiles.has(path)) rendering.push(file);
		else logic.push(file);
	}
	if (logic.length === 0) fail("計算に入るファイルがカバレッジにありません。");

	const logicTotals = sumCounts(logic);
	const renderingTotals = sumCounts(rendering);
	const summary = table(metricHeader("区分"), [
		[LOGIC_GROUP, ...countCells(logicTotals)],
		[RENDERING_GROUP, ...countCells(renderingTotals)],
	]);
	const lowest = logic.toSorted(compareFiles).slice(0, LOWEST_LOGIC_FILES);
	const lowestRows: string[][] = [];
	for (const file of lowest) lowestRows.push([file.path, ...countCells(file.counts)]);
	const lowestTable = table(metricHeader("ファイル"), lowestRows);
	const failures = [
		...shortfalls(LOGIC_GROUP, logicTotals, LOGIC_MINIMUM),
		...shortfalls(RENDERING_GROUP, renderingTotals, RENDERING_MINIMUM),
	];
	const parts = [
		"## カバレッジ",
		"",
		summary,
		"",
		`基準は、${minimumText(LOGIC_GROUP, LOGIC_MINIMUM)}。${minimumText(RENDERING_GROUP, RENDERING_MINIMUM)}。`,
		"",
		"### 計算のうち割合の低いファイル",
		"",
		`文、分岐、関数、行の順で比べ、低いものから最大 ${LOWEST_LOGIC_FILES} 件です。`,
		"",
		lowestTable,
	];
	if (failures.length > 0) {
		parts.push("", "### 基準を下回った項目", "");
		for (const message of failures) parts.push(`- ${message}`);
	}
	return { markdown: parts.join("\n"), failed: failures.length > 0 };
}

function writeStepSummary(markdown: string): void {
	const summaryFile = process.env["GITHUB_STEP_SUMMARY"];
	if (summaryFile === undefined || summaryFile === "") return;
	try {
		appendFileSync(summaryFile, `\n${markdown}\n`);
	} catch (error) {
		const detail = error instanceof Error ? error.message : "不明なエラー";
		fail(`GITHUB_STEP_SUMMARY に書けません。${detail}`);
	}
}

const args = process.argv.slice(2);
if (args.length > 0) {
	console.error("使い方: bun scripts/check-coverage.ts");
	process.exit(2);
}

const measured = readSummary();
assertRenderingFiles(measured);
const report = buildReport(measured);
console.log(report.markdown);
writeStepSummary(report.markdown);
if (report.failed) process.exit(1);
