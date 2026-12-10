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
const database = process.argv[2] ?? "DB-dungeon-life";
const migrationsDir = path.resolve(import.meta.dirname, "../migrations");

function run(sql: string): unknown[][] {
	const output = execFileSync("cf", ["d1", "raw", database, "--local", "--quiet", "--sql", sql], {
		encoding: "utf8",
		shell: process.platform === "win32",
	});
	const parsed: unknown = JSON.parse(output);
	if (!Array.isArray(parsed)) throw new Error("cf d1 raw の出力が配列ではありません。");
	const last: unknown = parsed.at(-1);
	if (last === undefined) return [];
	if (typeof last !== "object" || last === null) throw new Error("cf d1 raw の結果がオブジェクトではありません。");
	const results = "results" in last ? last.results : undefined;
	if (results === undefined || results === null) return [];
	if (typeof results !== "object") throw new Error("cf d1 raw の results がオブジェクトではありません。");
	const rows = "rows" in results ? results.rows : undefined;
	if (rows === undefined || rows === null) return [];
	if (!Array.isArray(rows) || !rows.every((row: unknown) => Array.isArray(row))) {
		throw new Error("cf d1 raw の rows が行の配列ではありません。");
	}
	return rows;
}

run(
	"CREATE TABLE IF NOT EXISTS d1_migrations (" +
		"id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)",
);
const applied = new Set(run("SELECT name FROM d1_migrations").map((row) => String(row[0])));
const pending = readdirSync(migrationsDir)
	.filter((file) => file.endsWith(".sql") && !applied.has(file))
	.toSorted();

for (const file of pending) {
	run(readFileSync(path.join(migrationsDir, file), "utf8"));
	run(`INSERT INTO d1_migrations (name) VALUES ('${file.replaceAll("'", "''")}')`);
	console.log(`applied ${file}`);
}
console.log(pending.length === 0 ? "Local database is up to date." : `Applied ${pending.length} migration(s).`);
