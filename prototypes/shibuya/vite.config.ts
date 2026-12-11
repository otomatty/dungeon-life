import { defineConfig, searchForWorkspaceRoot } from "vite-plus";

export default defineConfig({
	envDir: false,
	server: { fs: { allow: [searchForWorkspaceRoot(process.cwd())] } },
});
