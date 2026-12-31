import { describe, expect, it, vi } from "vite-plus/test";
import { SaveClient, type SaveStorage } from "../src/client/save/SaveClient.ts";
import { newGame } from "../src/client/game/newGame.ts";
import type { SaveData } from "../src/shared/save.ts";

const PLAYER_ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const ID_KEY = "dungeon-life:player-id";
const SAVE_KEY = "dungeon-life:save";
const deviceSave: SaveData = { ...newGame(7), playTimeSec: 30, gold: 12, items: { grass: 2 } };

function storageFor(entries: Record<string, string> = {}): SaveStorage {
	const values = new Map(Object.entries(entries));
	return {
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, value) => void values.set(key, value),
	};
}

type Request = (path: string, options: RequestInit) => Promise<Response>;

const offline = () => Promise.reject(new Error("network unavailable"));

function storageUnavailable(): never {
	throw new Error("storage unavailable");
}

describe("SaveClient", () => {
	it("keeps a device copy on server success and prefers the server when loading", async () => {
		const storage = storageFor({ [ID_KEY]: PLAYER_ID });
		const serverSave = { ...deviceSave, playTimeSec: 300 };
		const request = vi.fn<Request>(() => Promise.resolve(Response.json({ save: serverSave })));
		const saves = new SaveClient(storage, request);

		expect(await saves.save(deviceSave)).toBe("server");
		expect(storage.getItem(SAVE_KEY)).toBe(JSON.stringify(deviceSave));
		expect(await saves.load()).toEqual(serverSave);
		expect(request.mock.calls.map(([path]) => path)).toEqual([`/api/saves/${PLAYER_ID}`, `/api/saves/${PLAYER_ID}`]);
		expect(request.mock.calls[0]?.[1]).toMatchObject({
			method: "PUT",
			keepalive: true,
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(deviceSave),
		});
		expect(request.mock.calls[1]?.[1].method).toBeUndefined();
	});

	it("goes on from the device copy when the server never got the last save", async () => {
		const storage = storageFor({ [ID_KEY]: PLAYER_ID, [SAVE_KEY]: JSON.stringify(deviceSave) });
		const earlier = { ...deviceSave, playTimeSec: 29 };
		const saves = new SaveClient(storage, () => Promise.resolve(Response.json({ save: earlier })));
		expect(await saves.load()).toEqual(deviceSave);
	});

	it.each([
		["network failure", offline],
		["HTTP 500", () => Promise.resolve(new Response(null, { status: 500 }))],
	])("uses the device copy on %s", async (_name, request) => {
		const saves = new SaveClient(storageFor({ [ID_KEY]: PLAYER_ID }), request);
		expect(await saves.save(deviceSave)).toBe("device");
		expect(await saves.load()).toEqual(deviceSave);
	});

	it("passes active abort signals and falls back when save and load time out", async () => {
		const activeSignals: boolean[] = [];
		const request = vi.fn<Request>((_path, { signal }) => {
			activeSignals.push(signal instanceof AbortSignal && !signal.aborted);
			return Promise.reject(new DOMException("The operation timed out.", "TimeoutError"));
		});
		const saves = new SaveClient(storageFor({ [ID_KEY]: PLAYER_ID }), request);
		expect(await saves.save(deviceSave)).toBe("device");
		expect(await saves.load()).toEqual(deviceSave);
		expect(activeSignals).toEqual([true, true]);
	});

	it.each([
		["invalid JSON", () => new Response("{")],
		["no object", () => Response.json(null)],
		["no save field", () => Response.json({})],
		["invalid save", () => Response.json({ save: { ...deviceSave, gold: -1 } })],
	])("falls back when the successful response has %s", async (_name, respond) => {
		const storage = storageFor({ [ID_KEY]: PLAYER_ID, [SAVE_KEY]: JSON.stringify(deviceSave) });
		const saves = new SaveClient(storage, () => Promise.resolve(respond()));
		expect(await saves.load()).toEqual(deviceSave);
	});

	it("loads the old ID and save keys, and writes the ID under the current key", async () => {
		const storage = storageFor({
			"pixel-diorama:player-id": PLAYER_ID,
			"pixel-diorama:save": JSON.stringify(deviceSave),
		});
		const request = vi.fn<Request>(offline);
		const saves = new SaveClient(storage, request);
		expect(await saves.load()).toEqual(deviceSave);
		expect(request.mock.calls[0]?.[0]).toBe(`/api/saves/${PLAYER_ID}`);
		expect(storage.getItem(ID_KEY)).toBe(PLAYER_ID);
	});

	it("recovers both the ID and save in memory when storage throws", async () => {
		const storage = { getItem: storageUnavailable, setItem: storageUnavailable };
		const firstRequest = vi.fn<Request>(offline);
		const secondRequest = vi.fn<Request>(offline);
		const saves = new SaveClient(storage, firstRequest);
		expect(await saves.save(deviceSave)).toBe("device");

		const reopened = new SaveClient(storage, secondRequest);
		expect(await reopened.load()).toEqual(deviceSave);
		expect(firstRequest).toHaveBeenCalledTimes(1);
		expect(secondRequest).toHaveBeenCalledTimes(1);
		expect(secondRequest.mock.calls[0]?.[0]).toBe(firstRequest.mock.calls[0]?.[0]);
	});

	it("replaces a malformed ID and ignores a malformed local save", async () => {
		const storage = storageFor({ [ID_KEY]: "broken", [SAVE_KEY]: "{" });
		const saves = new SaveClient(storage, offline);
		expect(await saves.load()).toBeNull();
		expect(storage.getItem(ID_KEY)).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u);
	});

	it("puts a device copy that it cannot read aside before the next save takes its place", async () => {
		const fromLater = JSON.stringify({ ...deviceSave, version: 99 });
		const storage = storageFor({ [ID_KEY]: PLAYER_ID, [SAVE_KEY]: fromLater });
		const saves = new SaveClient(storage, offline);
		expect(await saves.load()).toBeNull();
		await saves.save(deviceSave);
		expect(storage.getItem(SAVE_KEY)).toBe(JSON.stringify(deviceSave));
		expect(storage.getItem("dungeon-life:unreadable-save")).toBe(fromLater);
	});

	it("creates a UUID v4 from random bytes when randomUUID is unavailable", async () => {
		const storage = storageFor({ [ID_KEY]: "broken", [SAVE_KEY]: JSON.stringify(deviceSave) });
		const bytesOnly = { getRandomValues: crypto.getRandomValues.bind(crypto) };
		const saves = new SaveClient(storage, offline, bytesOnly);
		expect(storage.getItem(ID_KEY)).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u);
		expect(await saves.load()).toEqual(deviceSave);
	});
});
