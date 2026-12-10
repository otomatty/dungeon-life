import { defineConfig, devices } from "@playwright/test";

// GPU がなくても WebGL が動くよう、ソフトウェアで描く。
const SOFTWARE_GL = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
const PORT = 5173;
const ci = process.env["CI"] !== undefined && process.env["CI"] !== "";

export default defineConfig({
	testDir: "e2e",
	testMatch: "*.spec.ts",
	// ソフトウェア描画は遅いので、1 つのテストに余裕を持たせる。待ちは状態の変化で決め、時間では決めない。
	timeout: 90_000,
	expect: { timeout: 15_000 },
	forbidOnly: ci,
	retries: ci ? 1 : 0,
	// 描画が重く、並べると互いに遅くなって不安定になるので、1 つずつ動かす。
	workers: 1,
	reporter: ci ? [["list"], ["html", { open: "never" }]] : "list",
	use: {
		baseURL: `http://localhost:${PORT}`,
		screenshot: "only-on-failure",
		trace: "on-first-retry",
	},
	projects: [
		{
			name: "chromium",
			use: { ...devices["Desktop Chrome"], launchOptions: { args: SOFTWARE_GL } },
		},
	],
	webServer: {
		// セーブの API が使うローカルの D1 に表を作ってから、開発サーバーを起動する。
		command: "bun run db:local && bun run dev",
		url: `http://localhost:${PORT}/`,
		reuseExistingServer: !ci,
		// 終わるときは、まず穏やかに止めるよう頼む(強制終了だと、子のプロセスが残って Playwright が終わらない)。
		gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
		timeout: 120_000,
	},
});
