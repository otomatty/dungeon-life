import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

const ALLOCATION = "no-alloc-in-update";
const TEXT = "text-in-content";
const cases: readonly (readonly [file: string, source: string, rule?: typeof ALLOCATION | typeof TEXT])[] = [
	["src/class-update.ts", "class Actor { update() { return new Vector3(); } }", ALLOCATION],
	["src/object-update.ts", "export const actor = { update() { return new Vector3(); } };", ALLOCATION],
	["src/arrow-update.ts", "export const actor = { update: () => new Vector3() };", ALLOCATION],
	["src/update-camera.ts", "export function updateCamera() { return new Vector3(); }", ALLOCATION],
	["src/nested-update.ts", "export function update() { return [0].map(() => new Vector3()); }", ALLOCATION],
	["src/namespace.ts", "export function update() { return new THREE.Vector3(); }", ALLOCATION],
	["src/client/game/Game.ts", "class Game { frame = () => new Vector3(); }", ALLOCATION],
	["src/other-frame.ts", "class Game { frame = () => new Vector3(); }"],
	["src/constructor.ts", "class Actor { constructor() { this.position = new Vector3(); } }"],
	["src/assigned-arrow.ts", "class Actor { constructor() { this.update = () => new Vector3(); } }", ALLOCATION],
	[
		"src/assigned-function.ts",
		"class Actor { constructor() { this.updateCamera = function () { return new Vector3(); }; } }",
		ALLOCATION,
	],
	["src/assigned-variable.ts", "let update; update = () => new Vector3();", ALLOCATION],
	["src/assigned-string.ts", 'actor["update"] = () => new Vector3();', ALLOCATION],
	["src/assigned-computed.ts", "actor[update] = () => new Vector3();"],
	[
		"src/three-import.ts",
		'import { Vector3 } from "three"; export function update() { return new Vector3(); }',
		ALLOCATION,
	],
	[
		"src/aliased-import.ts",
		'import { Vector3 as Vec3 } from "three"; export function update() { return new Vec3(); }',
		ALLOCATION,
	],
	[
		"src/namespace-import.ts",
		'import * as T from "three"; export function update() { return new T.Vector3(); }',
		ALLOCATION,
	],
	["src/other-import.ts", 'import { Color } from "./palette.ts"; export function update() { return new Color(); }'],
	[
		"src/other-namespace.ts",
		'import * as THREE from "./palette.ts"; export function update() { return new THREE.Color(); }',
	],
	["src/field.ts", "class Actor { updatePosition = new Vector3(); }"],
	["src/map.ts", "export function update() { return new Map(); }"],
	["src/japanese.ts", 'export const label = "こんにちは";', TEXT],
	["src/template.ts", "export const label = `第${1}階`;", TEXT],
	["src/katakana.ts", 'export const label = "パン";', TEXT],
	["src/english.ts", 'export const label = "Hello";'],
	["src/punctuation.ts", 'export const label = "（……！）";'],
	["src/error.ts", 'throw new Error("日本語");'],
	["src/type-error.ts", "throw new TypeError(`要素 ${id} が必要です。`);"],
	["src/comment.ts", "// 日本語\nexport const count = 1;"],
	["src/client/game/content.ts", 'export const label = "こんにちは";'],
	["src/client/game/dungeon/autoplay.ts", 'export const label = "集計";'],
	["src/client/game/dungeon/autoplayStats.ts", 'export const label = "集計";'],
	["test/outside-src.ts", 'export const label = "日本語";'],
];

interface Diagnostic {
	filename: string;
	code: string;
	severity: string;
}

function isDiagnostic(entry: unknown): entry is Diagnostic {
	return (
		typeof entry === "object" &&
		entry !== null &&
		"filename" in entry &&
		typeof entry.filename === "string" &&
		"code" in entry &&
		typeof entry.code === "string" &&
		"severity" in entry &&
		typeof entry.severity === "string"
	);
}

function checkCases(directory: string): boolean {
	const config = {
		categories: { correctness: "off" },
		jsPlugins: [resolve(import.meta.dirname, "lint/game-plugin.ts")],
		overrides: [{ files: ["src/**/*.ts"], rules: { [`game/${ALLOCATION}`]: "error", [`game/${TEXT}`]: "error" } }],
	};
	writeFileSync(join(directory, "oxlint.json"), JSON.stringify(config));
	for (const [file, source] of cases) {
		const filename = join(directory, file);
		mkdirSync(dirname(filename), { recursive: true });
		writeFileSync(filename, `${source}\n`);
	}

	// Run the CLI entry with Bun so Windows and Unix use the same arguments without shell escaping.
	const oxlint = resolve(import.meta.dirname, "../node_modules/oxlint/bin/oxlint");
	const result = spawnSync(process.execPath, [oxlint, "-c", "oxlint.json", "-f", "json", "src", "test"], {
		cwd: directory,
		encoding: "utf8",
	});
	if (result.error !== undefined) throw result.error;
	if (result.status !== 0 && result.status !== 1) {
		throw new Error(
			`Oxlint の実行に失敗しました (${result.status ?? result.signal})。\n${result.stderr}${result.stdout}`,
		);
	}
	if (result.stdout.trim() === "") throw new Error(`Oxlint の出力がありません。\n${result.stderr}`);
	const output: unknown = JSON.parse(result.stdout);
	if (
		typeof output !== "object" ||
		output === null ||
		!("diagnostics" in output) ||
		!Array.isArray(output.diagnostics) ||
		!output.diagnostics.every(isDiagnostic)
	) {
		throw new Error(`Oxlint の診断を読み取れません。\n${result.stdout}${result.stderr}`);
	}

	const diagnostics = new Map<string, string[]>();
	for (const { filename, code, severity } of output.diagnostics) {
		const file = relative(directory, resolve(directory, filename)).replaceAll("\\", "/");
		const reports = diagnostics.get(file) ?? [];
		reports.push(`${severity} ${code}`);
		diagnostics.set(file, reports);
	}
	let passed = true;
	for (const [file, , rule] of cases) {
		const expected = rule === undefined ? [] : [`error game(${rule})`];
		const actual = diagnostics.get(file) ?? [];
		diagnostics.delete(file);
		if (actual.length === expected.length && actual[0] === expected[0]) continue;
		console.error(
			`${file} は ${expected.join(", ") || "診断なし"} を期待しましたが、${actual.join(", ") || "診断なし"} でした。`,
		);
		passed = false;
	}
	for (const [file, reports] of diagnostics) {
		console.error(`${file} に想定外の診断がありました。${reports.join(", ")}`);
		passed = false;
	}
	return passed && result.status === 1;
}

const directory = mkdtempSync(join(tmpdir(), "dungeon-life-lint-"));
try {
	if (checkCases(directory)) console.log(`独自の Lint ルール 2 件のテストが通りました (${cases.length} 例)。`);
	else process.exitCode = 1;
} catch (error) {
	console.error(error);
	process.exitCode = 1;
} finally {
	rmSync(directory, { recursive: true, force: true });
}
