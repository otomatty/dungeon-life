// Runs the dungeon autoplay over a range of seeds and reports the results.
// Usage: bun run autoplay [--seeds <count>] [--from <first seed>] [--no-retreat] [--json <path>]

import { appendFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { playRun, type RunReport } from "../src/client/game/dungeon/autoplay.ts";
import { formatSummary, summarize } from "../src/client/game/dungeon/autoplayStats.ts";

function usage(): never {
	console.error("使い方: bun run autoplay [--seeds <個数>] [--from <最初の種>] [--no-retreat] [--json <出力先>]");
	process.exit(2);
}

function positiveInteger(value: string): number {
	const number = Number(value);
	if (!/^\d+$/u.test(value) || !Number.isSafeInteger(number) || number < 1) usage();
	return number;
}

function readOptions() {
	try {
		const { values } = parseArgs({
			options: {
				seeds: { type: "string", default: "200" },
				from: { type: "string", default: "1" },
				"no-retreat": { type: "boolean", default: false },
				json: { type: "string" },
			},
		});
		const seeds = positiveInteger(values.seeds);
		const from = positiveInteger(values.from);
		const to = from + (seeds - 1);
		if (!Number.isSafeInteger(to) || values.json === "") usage();
		return { seeds, from, to, retreat: !values["no-retreat"], json: values.json };
	} catch {
		return usage();
	}
}

const { seeds, from, to, retreat, json } = readOptions();
const reports: RunReport[] = [];
for (let offset = 0; offset < seeds; offset += 1) {
	reports.push(playRun(from + offset, { retreat }));
}
const summary = summarize(reports);
const title = `自動プレイの集計(種 ${from}〜${to}、引き返す判断${retreat ? "あり" : "なし"})`;
const markdown = formatSummary(summary, title);
console.log(markdown);

if (summary.anomalies.length > 0) {
	const anomalousSeeds = summary.anomalies.map(({ seed }) => seed).join("、");
	console.error(`異常 ${summary.anomalies.length} 件 (種 ${anomalousSeeds})`);
	process.exitCode = 1;
}

try {
	const summaryFile = process.env["GITHUB_STEP_SUMMARY"] ?? "";
	if (summaryFile !== "") appendFileSync(summaryFile, `\n${markdown}\n`);
} catch (error) {
	const detail = error instanceof Error ? error.message : String(error);
	console.error(`GitHub Actions の要約に追記できません。 ${detail}`);
	process.exitCode = 1;
}

try {
	if (json !== undefined) {
		const result = { options: { from, to, seeds, retreat }, summary, reports };
		writeFileSync(json, `${JSON.stringify(result, null, "\t")}\n`);
	}
} catch (error) {
	const detail = error instanceof Error ? error.message : String(error);
	console.error(`JSON を書き出せません。 ${detail}`);
	process.exitCode = 1;
}
