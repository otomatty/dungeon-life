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
		},
	},
});
