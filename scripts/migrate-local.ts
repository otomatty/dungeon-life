// Applies the SQL files in ./migrations to the local D1 database used by `cf dev`.
//
// `cf d1 migrations apply` needs a real database ID, which only exists once the database has
// been created on Cloudflare. This script covers local development before that point. It records
// what it applied in the same `d1_migrations` table, so both tools agree on what has run.
//
// Usage: bun run db:local

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** Name `cf dev` gives a D1 database that has no ID yet: "<binding>-<worker name>". */
const database = process.argv[2] ?? "DB-pixel-diorama";
const migrationsDir = path.resolve(import.meta.dirname, "../migrations");

function run(sql: string): unknown[][] {
	const output = execFileSync("cf", ["d1", "raw", database, "--local", "--quiet", "--sql", sql], {
		encoding: "utf8",
		shell: process.platform === "win32",
	});
	const [last] = (JSON.parse(output) as { results?: { rows?: unknown[][] } }[]).slice(-1);
	return last?.results?.rows ?? [];
}

run(
	"CREATE TABLE IF NOT EXISTS d1_migrations (" +
		"id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)",
);
const applied = new Set(run("SELECT name FROM d1_migrations").map((row) => String(row[0])));
const pending = readdirSync(migrationsDir)
	.filter((file) => file.endsWith(".sql") && !applied.has(file))
	.sort();

for (const file of pending) {
	run(readFileSync(path.join(migrationsDir, file), "utf8"));
	run(`INSERT INTO d1_migrations (name) VALUES ('${file.replaceAll("'", "''")}')`);
	console.log(`applied ${file}`);
}
console.log(pending.length === 0 ? "Local database is up to date." : `Applied ${pending.length} migration(s).`);
