import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, searchForWorkspaceRoot } from "vite-plus";

const outDir = resolve(import.meta.dirname, "dist");

export default defineConfig({
	base: "./",
	envDir: false,
	server: { fs: { allow: [searchForWorkspaceRoot(process.cwd())] } },
	build: { outDir, emptyOutDir: true },
	plugins: [
		{
			name: "remove-local-chunk",
			apply: "build",
			closeBundle: {
				order: "post",
				handler() {
					rmSync(resolve(outDir, "chunk"), { recursive: true, force: true });
				},
			},
		},
	],
});
