import { Farm } from "../src/client/game/farm.ts";
import { NPCS, tileCenter, YARD, type TilePos } from "../src/client/game/map.ts";
import { newGame } from "../src/client/game/newGame.ts";
import { createRandom } from "../src/client/game/random.ts";
import { Village } from "../src/client/game/village.ts";
import { Wanderer } from "../src/client/game/wander.ts";
import type { Worker } from "../src/client/game/worker.ts";
import type { SaveData } from "../src/shared/save.ts";
import { VALLEY } from "./valley.ts";

// 住民が働く様子を、画面なしで確かめる道具。

export const YOUNG_MAN = "youngMan";
/** 道のすぐ南の荒れ地。この周り 5 × 5 マスに、刈れる草が 15 マスある。 */
export const FIELD: TilePos = { tx: 48, tz: 25 };
/** 主人公の立つ所。住民の仕事を見ているだけで、邪魔をしない。 */
export const ASIDE = tileCenter(50, 21);

export interface Scene {
	farm: Farm;
	village: Village;
	worker: Worker;
}

/** 住民 1 人の村。`village` は、セーブの村のうち、はじめと違うところ。`tallied` は、割り符を持っているか。 */
export function startVillage(
	village: Partial<SaveData["village"]> = {},
	farm = new Farm(VALLEY),
	tallied = false,
): Scene {
	const made = new Village({ ...newGame(1).village, ...village }, farm, tallied);
	return { farm, village: made, worker: join({ farm, village: made }, YOUNG_MAN) };
}

/** 住民を 1 人、いつもの居場所で村に加える。 */
export function join({ farm, village }: Pick<Scene, "farm" | "village">, id: string): Worker {
	const npc = NPCS.find((one) => one.id === id);
	if (npc === undefined) throw new Error(`${id} が NPCS にいません。`);
	return village.addWorker(id, new Wanderer(tileCenter(npc.tx, npc.tz), npc.wander, createRandom(3), farm.blocked));
}

/** 時間を進める。`until` が真になったら、そこで止める。かかった秒数を返す。 */
export function pass(
	{ village }: Pick<Scene, "village">,
	seconds: number,
	until: () => boolean = () => false,
	hero = ASIDE,
): number {
	const STEP = 0.05;
	let passed = 0;
	while (passed < seconds && !until()) {
		for (const worker of village.workers) worker.update(STEP, hero);
		passed += STEP;
	}
	return passed;
}

/** 荒れ地の草を刈って置き場に置く仕事を、見せて任せる。 */
export function entrustMowing({ village, worker }: Scene, at = FIELD): void {
	village.teach(worker);
	village.show({ do: "reap", item: "grass", at });
	village.show({ do: "put", item: "grass", count: null, building: YARD.id });
	if (!village.entrust(worker)) throw new Error("仕事を任せられません。");
}
