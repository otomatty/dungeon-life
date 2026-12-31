import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import migration from "../migrations/0001_create_saves.sql?raw";
import { Farm } from "../src/client/game/farm.ts";
import { SAVE_VERSION, type SaveData } from "../src/shared/save.ts";
import app from "../src/worker/index.ts";

// These tests run inside the Workers runtime against a local D1 database.

const save: SaveData = {
	version: SAVE_VERSION,
	player: { x: 1.5, z: -2.25, facing: "left" },
	timeOfDay: "night",
	playTimeSec: 42,
	gold: 120,
	bestFloor: 2,
	clears: 0,
	land: ["", "..oc"],
	materials: { grass: 2, stone: 0, wood: 0 },
};

function request(path: string, init?: RequestInit): Promise<Response> {
	return exports.default.fetch(new Request(`https://game.example${path}`, init));
}

function put(path: string, body: string): Promise<Response> {
	return request(path, { method: "PUT", headers: { "Content-Type": "application/json" }, body });
}

beforeAll(async () => {
	await env.DB.prepare(migration).run();
});

describe("save API", () => {
	it("reports health without caching", async () => {
		const response = await request("/api/health");
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true });
		expect(response.headers.get("Cache-Control")).toBe("no-store");
	});

	it("returns an empty result for a player with no save", async () => {
		const response = await request(`/api/saves/${crypto.randomUUID()}`);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ save: null, updatedAt: null });
	});

	it("stores a save and reads it back", async () => {
		const playerId = crypto.randomUUID();
		const stored = await put(`/api/saves/${playerId}`, JSON.stringify(save));
		expect(stored.status).toBe(200);

		const loaded = await request(`/api/saves/${playerId}`);
		expect(loaded.status).toBe(200);
		expect(await loaded.json()).toMatchObject({ save });
	});

	it("has room for a farm that is cleared to the last tile", async () => {
		const farm = new Farm();
		farm.tiles.forEach((row, tz) => {
			row.forEach((_tile, tx) => {
				while (farm.work(tx, tz) !== null);
			});
		});
		const cleared = { ...save, land: farm.draw(), materials: farm.materials };
		const playerId = crypto.randomUUID();
		expect((await put(`/api/saves/${playerId}`, JSON.stringify(cleared))).status).toBe(200);
		expect(await (await request(`/api/saves/${playerId}`)).json()).toMatchObject({ save: cleared });
	});

	it("overwrites an earlier save for the same player", async () => {
		const playerId = crypto.randomUUID();
		await put(`/api/saves/${playerId}`, JSON.stringify(save));
		await put(`/api/saves/${playerId}`, JSON.stringify({ ...save, playTimeSec: 99 }));

		const loaded = await request(`/api/saves/${playerId}`);
		expect(await loaded.json()).toMatchObject({ save: { playTimeSec: 99 } });
	});

	it("rejects an invalid player id", async () => {
		const response = await put("/api/saves/not-a-uuid", JSON.stringify(save));
		expect(response.status).toBe(400);
		expect(await response.json()).toEqual({ error: "invalid_player_id" });
	});

	it("rejects a read for an invalid player id", async () => {
		const response = await request("/api/saves/not-a-uuid");
		expect(response.status).toBe(400);
		expect(await response.json()).toEqual({ error: "invalid_player_id" });
	});

	it.each([
		{ problem: "malformed JSON", data: "{not json" },
		{ problem: "an unsupported version", data: JSON.stringify({ ...save, version: 7 }) },
	])("ignores a stored save with $problem", async ({ data }) => {
		const playerId = crypto.randomUUID();
		await env.DB.prepare("INSERT INTO saves (player_id, data, updated_at) VALUES (?1, ?2, ?3)")
			.bind(playerId, data, "2026-12-10T00:00:00.000Z")
			.run();

		const response = await request(`/api/saves/${playerId}`);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ save: null, updatedAt: null });
		expect(response.headers.get("Cache-Control")).toBe("no-store");
	});

	it("returns an uncached generic error when the database binding is unavailable", async () => {
		const response = await app.request(`/api/saves/${crypto.randomUUID()}`);

		expect(response.status).toBe(500);
		expect(await response.json()).toEqual({ error: "internal_error" });
		expect(response.headers.get("Cache-Control")).toBe("no-store");
	});

	it("rejects malformed JSON and invalid save data", async () => {
		const playerId = crypto.randomUUID();
		expect((await put(`/api/saves/${playerId}`, "{not json")).status).toBe(400);
		expect((await put(`/api/saves/${playerId}`, JSON.stringify({ ...save, version: 7 }))).status).toBe(400);
		expect(await (await request(`/api/saves/${playerId}`)).json()).toMatchObject({ save: null });
	});

	it("rejects an oversized body", async () => {
		const response = await put(`/api/saves/${crypto.randomUUID()}`, JSON.stringify({ padding: "x".repeat(8192) }));
		expect(response.status).toBe(413);
	});

	it("answers unknown API routes with JSON", async () => {
		const response = await request("/api/unknown");
		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({ error: "not_found" });
	});
});
