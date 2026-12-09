import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [cloudflare()],
	build: {
		// The game ships as one bundle (three.js included), which is larger than Vite's default warning size.
		chunkSizeWarningLimit: 800,
	},
	fmt: { useTabs: true, printWidth: 120 },
	lint: {
		options: { typeAware: true, typeCheck: true },
	},
});
