import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [cloudflareTest({ config: true })],
	// `--coverage` を付けたときだけ測る。`bun run test` では無効のまま。
	test: {
		coverage: {
			provider: "istanbul",
			include: ["src/**/*.ts"],
			reporter: ["text", "json-summary"],
			reportsDirectory: "coverage",
		},
	},
});
