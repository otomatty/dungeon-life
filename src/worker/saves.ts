import { parseSaveData, type SaveData, type SaveResponse } from "../shared/save.ts";

interface SaveRow {
	data: string;
	updated_at: string;
}

const NO_SAVE: SaveResponse = { save: null, updatedAt: null };

export async function loadSave(db: D1Database, playerId: string): Promise<SaveResponse> {
	const row = await db
		.prepare("SELECT data, updated_at FROM saves WHERE player_id = ?1")
		.bind(playerId)
		.first<SaveRow>();
	if (row === null) return NO_SAVE;

	let parsed: unknown;
	try {
		parsed = JSON.parse(row.data);
	} catch {
		return NO_SAVE;
	}
	const save = parseSaveData(parsed);
	return save === null ? NO_SAVE : { save, updatedAt: row.updated_at };
}

export async function storeSave(db: D1Database, playerId: string, save: SaveData): Promise<string> {
	const updatedAt = new Date().toISOString();
	await db
		.prepare(
			"INSERT INTO saves (player_id, data, updated_at) VALUES (?1, ?2, ?3) " +
				"ON CONFLICT (player_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at",
		)
		.bind(playerId, JSON.stringify(save), updatedAt)
		.run();
	return updatedAt;
}
