import { defineConfig, lazyPlugins } from "vite-plus";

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
	},
});
