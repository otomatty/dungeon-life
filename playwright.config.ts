import { defineConfig, devices } from "@playwright/test";

// GPU がなくても WebGL が動くよう、ソフトウェアで描く。
const SOFTWARE_GL = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
const PORT = 5173;
const ci = process.env["CI"] !== undefined && process.env["CI"] !== "";

export default defineConfig({
	testDir: "e2e",
	testMatch: "*.spec.ts",
	// ソフトウェア描画は遅いので、1 つのテストに余裕を持たせる。待ちは状態の変化で決め、時間では決めない。
	// CI は手元の 3 倍ほど遅い。手元で通る時間の 4 倍かかっても通るようにする。長い筋書きは個別に延ばす。
	timeout: 180_000,
	expect: { timeout: 30_000 },
	forbidOnly: ci,
	retries: ci ? 1 : 0,
	// 描画が重く、並べると互いに遅くなって不安定になるので、1 つずつ動かす。
	workers: 1,
	reporter: ci ? [["list"], ["html", { open: "never" }]] : "list",
	use: {
		baseURL: `http://localhost:${PORT}`,
		screenshot: "only-on-failure",
		// 動きの記録は CI のやり直しのときだけ。すべてで取ると時間が約 2 倍になる(手元で 2.7 分 → 5.4 分)。
		trace: "on-first-retry",
	},
	projects: [
		{
			name: "chromium",
			use: {
				...devices["Desktop Chrome"],
				// 画面を小さくして、ソフトウェア描画の 1 コマを軽くする(コマ数が少ないと、ゲームの時間が進まず待ちが長くなる)。
				viewport: { width: 640, height: 360 },
				launchOptions: { args: SOFTWARE_GL },
			},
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
