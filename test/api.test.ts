import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import migration from "../migrations/0001_create_saves.sql?raw";
import { MAP_DEPTH, MAP_WIDTH } from "../src/client/game/map.ts";
import { newGame } from "../src/client/game/newGame.ts";
import type { Step } from "../src/shared/plan.ts";
import { parseSaveData, type SaveData } from "../src/shared/save.ts";
import app from "../src/worker/index.ts";
import v3 from "./saves/v3.json";
import v4 from "./saves/v4.json";

// These tests run inside the Workers runtime against a local D1 database.

const save = v4;

const many = <T>(length: number, make: (index: number) => T) => Array.from({ length }, (_, index) => make(index));
const drawing = (sign: string) => many(MAP_DEPTH, () => sign.repeat(MAP_WIDTH));

/** The largest village the design allows (docs/world.md), with every tile of the map in use and everyone at work. */
function fullestVillage(): SaveData {
	const items = Object.fromEntries(many(12, (index) => [`goodsNumber${index}`, 1000 + index]));
	const at = { tx: 50, tz: 25, width: 10, depth: 10 };
	const steps: Step[] = many(20, () => ({ do: "water", item: "goodsNumber1", count: 100, at }));
	const task = { plan: "p10", marks: many(4, () => ({ step: 10, round: 1000, otherwise: false })), done: 10 };
	return {
		...newGame(0x7fffffff),
		items,
		gear: many(20, (index) => ({ kind: `gearNumber${index}`, plus: 10, worn: false })),
		land: { ground: drawing("o"), crops: drawing("w"), growth: drawing("9"), soil: drawing("9") },
		village: {
			stage: 6,
			districts: many(6, (index) => `districtNumber${index}`),
			buildings: many(30, (index) => ({
				id: `b${index}`,
				kind: "watermill",
				place: { tx: 50, tz: 25, turned: false },
				level: 3,
				work: 100,
				items: { wheat: 1000, flour: 1000, bread: 1000 },
			})),
			residents: many(12, (index) => ({
				id: `residentNumber${index}`,
				x: -12.345678901234567,
				z: -12.345678901234567,
				facing: "right",
				home: `b${index}`,
				skills: { till: 5, sow: 5, water: 5, reap: 5, grind: 5, bake: 5 },
				items: { wheat: 1000 },
				task,
			})),
			plans: many(12, (index) => ({ id: `p${index}`, steps })),
			trades: many(50, () => ({ day: 1000, item: "goodsNumber1", count: 1000, gold: 100_000 })),
			encyclopedia: many(60, (index) => `anEntryOfTheEncyclopedia${index}`),
		},
	};
}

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

	it("has room for the fullest village there can be", async () => {
		const village = fullestVillage();
		const playerId = crypto.randomUUID();
		expect((await put(`/api/saves/${playerId}`, JSON.stringify(village))).status).toBe(200);
		expect(await (await request(`/api/saves/${playerId}`)).json()).toMatchObject({ save: village });
	});

	it("brings a save that was stored by an earlier version up to date", async () => {
		const playerId = crypto.randomUUID();
		await env.DB.prepare("INSERT INTO saves (player_id, data, updated_at) VALUES (?1, ?2, ?3)")
			.bind(playerId, JSON.stringify(v3), "2026-12-30T00:00:00.000Z")
			.run();
		expect(await (await request(`/api/saves/${playerId}`)).json()).toEqual({
			save: parseSaveData(v3),
			updatedAt: "2026-12-30T00:00:00.000Z",
		});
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
		const response = await put(`/api/saves/${crypto.randomUUID()}`, JSON.stringify({ padding: "x".repeat(64 * 1024) }));
		expect(response.status).toBe(413);
	});

	it("answers unknown API routes with JSON", async () => {
		const response = await request("/api/unknown");
		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({ error: "not_found" });
	});
});
