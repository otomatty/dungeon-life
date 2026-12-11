import { defineConfig, lazyPlugins } from "vite-plus";
import { RENDERING_FILES } from "./scripts/rendering-files.ts";

const renderingImports = {
	regex: "^(?:three|postprocessing)(?:/|$)",
	message: "three と postprocessing の読み込みは描画と UI に置く。計算には必要な値を引数で渡す(#8)。",
};
const clientImports = {
	regex: "^(?:(?:\\.\\./)+|(?:/|\\.\\.?/)*src/)client(?:/|$)",
	message: "worker と shared から client を読み込まない。共有する型や処理は src/shared に置く(#8)。",
};
const workerImports = {
	regex: "^(?:(?:\\.\\./)+|(?:/|\\.\\.?/)*src/)worker(?:/|$)",
	message: "shared から worker を読み込まない。共有する型や処理は src/shared に置く(#8)。",
};
const domMessage = "DOM の操作は描画と UI に置く。計算には必要な値を引数で渡す(#8)。";
const domTypes = [
	"Window",
	"Document",
	"Navigator",
	"Storage",
	"Node",
	"Element",
	"HTMLElement",
	"HTMLCanvasElement",
	"HTMLImageElement",
	"HTMLAudioElement",
];
const domGlobals = [
	"window",
	"self",
	"document",
	"navigator",
	"localStorage",
	"sessionStorage",
	"requestAnimationFrame",
	"cancelAnimationFrame",
	"Image",
	"Audio",
	...domTypes,
];

export default defineConfig({
	plugins:
		lazyPlugins(async () => {
			const { cloudflare } = await import("@cloudflare/vite-plugin");
			return [cloudflare()];
		}) ?? [],
	build: {
		// The game ships as one bundle (three.js included), which is larger than Vite's default warning size.
		chunkSizeWarningLimit: 800,
	},
	fmt: { useTabs: true, printWidth: 120 },
	staged: {
		"*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}": ["vp fmt", "vp lint --deny-warnings"],
		"*.{css,html,json,jsonc,md,yaml,yml}": "vp fmt",
	},
	lint: {
		plugins: ["typescript", "unicorn", "oxc", "import", "promise", "vitest"],
		jsPlugins: ["./scripts/lint/game-plugin.ts"],
		categories: { correctness: "error", suspicious: "error", perf: "error", pedantic: "error" },
		options: {
			typeAware: true,
			typeCheck: true,
			denyWarnings: true,
			reportUnusedDisableDirectives: "error",
		},
		rules: {
			"typescript/no-explicit-any": "error",
			"typescript/no-unsafe-assignment": "error",
			"typescript/no-unsafe-member-access": "error",
			"typescript/no-unsafe-call": "error",
			"typescript/no-unsafe-return": "error",
			"typescript/no-unsafe-argument": "error",
			"typescript/no-non-null-assertion": "error",
			"typescript/no-unsafe-type-assertion": "error",
			"typescript/ban-ts-comment": ["error", { "ts-ignore": true, "ts-expect-error": "allow-with-description" }],
			"typescript/no-floating-promises": "error",
			"typescript/no-misused-promises": "error",
			"typescript/switch-exhaustiveness-check": "error",
			"typescript/prefer-readonly-parameter-types": "off", // three.js のオブジェクトなど、引数を更新する処理がある。
			"eslint/max-lines": "off", // ファイルの行数上限は別の issue で決める。
			"eslint/max-lines-per-function": "off", // 関数の行数上限は別の issue で決める。
			"eslint/max-depth": "off", // ネストの深さの上限は別の issue で決める。
			"eslint/max-classes-per-file": "off", // ファイルごとのクラス数上限は別の issue で決める。
			"import/max-dependencies": "off", // ファイルごとの依存数上限は別の issue で決める。
			"eslint/no-inline-comments": "off", // 描画の数値などは同じ行に補足があると読みやすい。
			"vitest/no-conditional-in-test": "off", // 地形の探索やテストデータの前提確認に分岐を使う。
			"vitest/valid-expect": ["error", { maxArgs: 2 }], // Vitest の第 2 引数は失敗時のメッセージ。
			"import/no-unassigned-import": ["error", { allow: ["**/*.css"] }], // CSS は読み込むだけで適用される。
		},
		overrides: [
			{
				files: ["src/**/*.ts"],
				rules: { "game/no-alloc-in-update": "error", "game/text-in-content": "error" },
			},
			{
				files: ["src/client/**/*.ts", "src/shared/**/*.ts"],
				excludeFiles: RENDERING_FILES,
				rules: {
					"eslint/no-restricted-properties": [
						"error",
						{
							object: "Math",
							property: "random",
							message: "計算のモジュールでは Math.random を使わない。random.ts の createRandom を使う(#8)。",
						},
					],
					"eslint/no-restricted-globals": [
						"error",
						{
							checkGlobalObject: true,
							globals: [
								// Oxlint 1.89 では new Date() を指定できる構文制限がないため、Date を大域変数として制限する。
								...["Date", "performance"].map((name) => ({
									name,
									message: "計算に必要な経過時間や手数は呼び出し元から引数で渡す(#8)。",
								})),
								...domGlobals.map((name) => ({ name, message: domMessage })),
							],
						},
					],
					"typescript/no-restricted-types": [
						"error",
						{ types: Object.fromEntries(domTypes.map((name) => [name, domMessage])) },
					],
				},
			},
			{
				files: ["src/client/**/*.ts"],
				excludeFiles: RENDERING_FILES,
				rules: {
					"eslint/no-restricted-imports": ["error", { patterns: [renderingImports] }],
				},
			},
			{
				files: ["src/shared/**/*.ts"],
				rules: {
					"eslint/no-restricted-imports": ["error", { patterns: [renderingImports, clientImports, workerImports] }],
				},
			},
			{
				files: ["src/worker/**/*.ts"],
				rules: {
					"eslint/no-restricted-imports": ["error", { patterns: [renderingImports, clientImports] }],
				},
			},
		],
	},
});
