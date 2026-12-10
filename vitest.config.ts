import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";
import { playwright } from "vite-plus/test/browser-playwright";

// GPU がなくても WebGL が動くよう、ソフトウェアで描く。
const SOFTWARE_GL = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];

export default defineConfig({
	test: {
		// `--coverage` を付けたときだけ測る。`bun run test` では無効のまま。
		coverage: {
			provider: "istanbul",
			include: ["src/**/*.ts"],
			reporter: ["text", "json-summary"],
			reportsDirectory: "coverage",
		},
		projects: [
			{
				// Workers のランタイムで動く、描画に依存しない計算のテスト。
				plugins: [cloudflareTest({ config: true })],
				test: { name: "workers", include: ["test/**/*.test.ts"], exclude: ["test/browser/**"] },
			},
			{
				// 本物のブラウザ(Chromium)で動く、画面の部品のテスト。マウスとキーボードの端末として動く。
				test: {
					name: "browser",
					include: ["test/browser/**/*.test.ts"],
					exclude: ["test/browser/touch/**"],
					browser: {
						enabled: true,
						headless: true,
						provider: playwright({ launchOptions: { args: SOFTWARE_GL } }),
						instances: [{ browser: "chromium" }],
					},
				},
			},
			{
				// 指で触る端末(スマートフォン)として動かすテスト。`pointer: coarse` が成り立つ。
				test: {
					name: "touch",
					include: ["test/browser/touch/**/*.test.ts"],
					browser: {
						enabled: true,
						headless: true,
						provider: playwright({
							launchOptions: { args: SOFTWARE_GL },
							contextOptions: { hasTouch: true, isMobile: true },
						}),
						instances: [{ browser: "chromium" }],
					},
				},
			},
		],
	},
});
