import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/worker/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "dungeon-life",
		compatibilityDate: "2026-12-03",
		entrypoint,
		// The game client (index.html + bundled assets) is served as static assets.
		// Only /api/* reaches the Worker; everything else falls back to index.html.
		assets: {
			notFoundHandling: "single-page-application",
			runWorkerFirst: ["/api/*"],
		},
		env: {
			// Save data. The database is provisioned on the first `cf deploy`.
			DB: bindings.d1({ name: "dungeon-life-db" }),
		},
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true },
		},
	},
});
