import { isPlayerId, parseSaveData, type SaveData } from "../../shared/save.ts";

const KEY_PREFIX = "dungeon-life:";
/** The prefix used under the project's earlier name; saves made then are still read. */
const OLD_KEY_PREFIX = "pixel-diorama:";
const PLAYER_ID_KEY = `${KEY_PREFIX}player-id`;
const LOCAL_SAVE_KEY = `${KEY_PREFIX}save`;
const REQUEST_TIMEOUT_MS = 4000;

export type SaveLocation = "server" | "device";

// Browser storage can be missing or throw (private mode, embedded previews),
// so every access is guarded and falls back to memory for this session.
const memory = new Map<string, string>();

function readStored(key: string): string | null {
	try {
		const stored =
			window.localStorage.getItem(key) ?? window.localStorage.getItem(key.replace(KEY_PREFIX, OLD_KEY_PREFIX));
		return stored ?? memory.get(key) ?? null;
	} catch {
		return memory.get(key) ?? null;
	}
}

function writeStored(key: string, value: string) {
	memory.set(key, value);
	try {
		window.localStorage.setItem(key, value);
	} catch {
		// Kept in memory only.
	}
}

function parseJson(text: string | null): unknown {
	if (text === null) return null;
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

function createPlayerId(): string {
	if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
	// randomUUID only exists on HTTPS and localhost. Opening the dev server from a phone over
	// plain HTTP is common, so build the same kind of ID (UUID v4) from random bytes there.
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
	bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
	const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Saves to the Worker API (D1) and keeps a copy on the device. When the API
 * cannot be reached, the device copy is used on its own, so the game stays
 * playable offline or when hosted as plain static files.
 */
export class SaveClient {
	private readonly playerId: string;

	constructor() {
		const stored = readStored(PLAYER_ID_KEY);
		this.playerId = stored !== null && isPlayerId(stored) ? stored : createPlayerId();
		writeStored(PLAYER_ID_KEY, this.playerId);
	}

	async load(): Promise<SaveData | null> {
		try {
			const response = await fetch(`/api/saves/${this.playerId}`, {
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			});
			if (response.ok) {
				const body: unknown = await response.json();
				const save = parseSaveData(typeof body === "object" && body !== null && "save" in body ? body.save : null);
				if (save !== null) return save;
			}
		} catch {
			// Fall through to the copy on this device.
		}
		return parseSaveData(parseJson(readStored(LOCAL_SAVE_KEY)));
	}

	async save(data: SaveData): Promise<SaveLocation> {
		writeStored(LOCAL_SAVE_KEY, JSON.stringify(data));
		try {
			const response = await fetch(`/api/saves/${this.playerId}`, {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(data),
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			});
			if (response.ok) return "server";
		} catch {
			// The device copy written above still stands.
		}
		return "device";
	}
}
