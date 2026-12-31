import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { isPlayerId, parseSaveData } from "../shared/save.ts";
import { loadSave, storeSave } from "./saves.ts";

/** Room for the largest village there can be (see docs/save.md). A page that is being closed can send no more than 64 KiB. */
const MAX_SAVE_BYTES = 64 * 1024;

const app = new Hono<{ Bindings: Env }>().basePath("/api");

// Save data is per-player and changes often: never cache API responses.
app.use(async (c, next) => {
	await next();
	c.header("Cache-Control", "no-store");
});

app.get("/health", (c) => c.json({ ok: true }));

app.get("/saves/:playerId", async (c) => {
	const playerId = c.req.param("playerId");
	if (!isPlayerId(playerId)) return c.json({ error: "invalid_player_id" }, 400);

	return c.json(await loadSave(c.env.DB, playerId));
});

app.put(
	"/saves/:playerId",
	bodyLimit({
		maxSize: MAX_SAVE_BYTES,
		onError: (c) => c.json({ error: "payload_too_large" }, 413),
	}),
	async (c) => {
		const playerId = c.req.param("playerId");
		if (!isPlayerId(playerId)) return c.json({ error: "invalid_player_id" }, 400);

		let body: unknown;
		try {
			body = await c.req.json();
		} catch {
			return c.json({ error: "invalid_json" }, 400);
		}
		const save = parseSaveData(body);
		if (save === null) return c.json({ error: "invalid_save_data" }, 400);

		const updatedAt = await storeSave(c.env.DB, playerId, save);
		return c.json({ ok: true, updatedAt });
	},
);

app.notFound((c) => c.json({ error: "not_found" }, 404));

app.onError((error, c) => {
	console.error(
		JSON.stringify({
			level: "error",
			message: error.message,
			stack: error.stack,
			method: c.req.method,
			path: c.req.path,
		}),
	);
	return c.json({ error: "internal_error" }, 500);
});

export default app;
