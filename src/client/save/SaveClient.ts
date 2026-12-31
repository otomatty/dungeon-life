import { isPlayerId, parseSaveData, type SaveData } from "../../shared/save.ts";

const KEY_PREFIX = "dungeon-life:";
/** The prefix used under the project's earlier name; saves made then are still read. */
const OLD_KEY_PREFIX = "pixel-diorama:";
const PLAYER_ID_KEY = `${KEY_PREFIX}player-id`;
const LOCAL_SAVE_KEY = `${KEY_PREFIX}save`;
/** Where a copy that could not be read is put aside: the next save takes its place. */
const UNREADABLE_SAVE_KEY = `${KEY_PREFIX}unreadable-save`;
const REQUEST_TIMEOUT_MS = 4000;

export type SaveLocation = "server" | "device";

export interface SaveStorage {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

/** `keepalive` is spelled out because the types of the Workers runtime, where this is tested, do not know it. */
interface SaveRequest extends RequestInit {
	keepalive?: boolean;
}

type SaveFetch = (path: string, options: SaveRequest) => Promise<Response>;
type PlayerIdCrypto = Pick<Crypto, "getRandomValues"> & Partial<Pick<Crypto, "randomUUID">>;

// Browser storage can be missing or throw (private mode, embedded previews),
// so every access is guarded and falls back to memory for this session.
const memory = new Map<string, string>();

function readStored(storage: SaveStorage, key: string): string | null {
	try {
		const stored = storage.getItem(key) ?? storage.getItem(key.replace(KEY_PREFIX, OLD_KEY_PREFIX));
		return stored ?? memory.get(key) ?? null;
	} catch {
		return memory.get(key) ?? null;
	}
}

function writeStored(storage: SaveStorage, key: string, value: string) {
	memory.set(key, value);
	try {
		storage.setItem(key, value);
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

function createPlayerId(crypto: PlayerIdCrypto): string {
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

	constructor(
		private readonly storage: SaveStorage,
		private readonly request: SaveFetch,
		playerIdCrypto: PlayerIdCrypto = crypto,
	) {
		const stored = readStored(storage, PLAYER_ID_KEY);
		this.playerId = stored !== null && isPlayerId(stored) ? stored : createPlayerId(playerIdCrypto);
		writeStored(storage, PLAYER_ID_KEY, this.playerId);
	}

	/** The latest save. The device has it when the last one did not reach the server, as when the page was closed. */
	async load(): Promise<SaveData | null> {
		const onServer = await this.loadFromServer();
		const text = readStored(this.storage, LOCAL_SAVE_KEY);
		const onDevice = parseSaveData(parseJson(text));
		if (text !== null && onDevice === null) writeStored(this.storage, UNREADABLE_SAVE_KEY, text);
		if (onServer === null || onDevice === null) return onServer ?? onDevice;
		return onDevice.playTimeSec > onServer.playTimeSec ? onDevice : onServer;
	}

	private async loadFromServer(): Promise<SaveData | null> {
		try {
			const response = await this.request(`/api/saves/${this.playerId}`, {
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			});
			if (response.ok) {
				const body: unknown = await response.json();
				return parseSaveData(typeof body === "object" && body !== null && "save" in body ? body.save : null);
			}
		} catch {
			// The copy on this device will have to do.
		}
		return null;
	}

	async save(data: SaveData): Promise<SaveLocation> {
		writeStored(this.storage, LOCAL_SAVE_KEY, JSON.stringify(data));
		try {
			const response = await this.request(`/api/saves/${this.playerId}`, {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(data),
				// The game also saves as the page is closed: the request may then outlive it.
				keepalive: true,
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			});
			if (response.ok) return "server";
		} catch {
			// The device copy written above still stands.
		}
		return "device";
	}
}
