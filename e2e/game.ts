// 通しのテストの共通の道具。ページを開く、セーブを用意して主人公を置く、画面から状態を読む、状態が変わるのを待つ。
// 「何ミリ秒待つ」とは書かない。ソフトウェア描画は遅いので、画面の状態が変わるのを待つ。
import { expect, type Locator, type Page } from "@playwright/test";
import { tileCenter } from "../src/client/game/map.ts";
import { SAVE_VERSION, type Facing, type SaveData } from "../src/shared/save.ts";

/** 町の名前(迷宮にいるあいだは別の名前が出る)。 */
const VILLAGE_NAME = "崖のふもとの村";

export const PLAYER_ID_KEY = "dungeon-life:player-id";
export const LOCAL_SAVE_KEY = "dungeon-life:save";

export interface OpenOptions {
	/** 迷宮の種(正の整数)。URL の `?seed=` で渡す。迷宮に入るテストでは必ず固定する。 */
	seed?: number;
	/** 迷宮を始める階。URL の `?floor=` で渡す。 */
	floor?: number;
	/** 最初に用意するセーブ。省略すると、新しい主人公が最初の場所から始まる。 */
	save?: SaveData;
}

/** 町のマスの真ん中に主人公を置いたセーブを作る。他の項目は上書きできる。 */
export function makeSave(
	tile: { tx: number; tz: number },
	overrides: Partial<Omit<SaveData, "version" | "player">> & { facing?: Facing } = {},
): SaveData {
	const { facing = "down", ...rest } = overrides;
	const { x, z } = tileCenter(tile.tx, tile.tz);
	return {
		version: SAVE_VERSION,
		player: { x, z, facing },
		timeOfDay: "day",
		playTimeSec: 0,
		gold: 0,
		bestFloor: 0,
		clears: 0,
		...rest,
	};
}

/**
 * ページを開き、読み込み中の表示が消えるまで待つ。プレイヤー ID は毎回新しく作り、サーバーのセーブと混ざらないようにする。
 * セーブは端末の写しとして先に置く(サーバーに無ければ、そこから戻る)。再読み込みでは上書きしない。
 */
export async function openGame(page: Page, options: OpenOptions = {}): Promise<void> {
	const { seed, floor, save } = options;
	const playerId = crypto.randomUUID();
	await page.addInitScript(
		({ idKey, saveKey, id, stored }) => {
			if (window.localStorage.getItem(idKey) === null) {
				window.localStorage.setItem(idKey, id);
				if (stored !== null) window.localStorage.setItem(saveKey, stored);
			}
		},
		{
			idKey: PLAYER_ID_KEY,
			saveKey: LOCAL_SAVE_KEY,
			id: playerId,
			stored: save === undefined ? null : JSON.stringify(save),
		},
	);
	const query = new URLSearchParams();
	if (seed !== undefined) query.set("seed", String(seed));
	if (floor !== undefined) query.set("floor", String(floor));
	const search = query.size === 0 ? "" : `?${query.toString()}`;
	await page.goto(`/${search}`);
	await waitForLoaded(page);
}

/** 読み込み中の表示が消え、ゲームが始まるまで待つ。 */
export async function waitForLoaded(page: Page): Promise<void> {
	await expect(page.locator("#loading")).toBeHidden();
	// 町では主人公の位置が画面に書かれる。最初の 1 コマが描かれたしるしになる。
	await expect(page.locator("body")).toHaveAttribute("data-player-x", /./u);
}

/** 画面の部品。 */
export const ui = {
	placeName: (page: Page): Locator => page.locator("#place-name"),
	placeFloor: (page: Page): Locator => page.locator("#place-floor"),
	turn: (page: Page): Locator => page.locator("#stat-turn"),
	/** 大きいボタン(F)の案内。 */
	promptMain: (page: Page): Locator => page.locator("#prompt-main"),
	/** 小さいボタン(Space)の案内。 */
	promptSecond: (page: Page): Locator => page.locator("#prompt-second"),
	log: (page: Page): Locator => page.locator("#log"),
	dialogue: (page: Page): Locator => page.locator("#dialogue"),
	toast: (page: Page): Locator => page.locator("#toast"),
	gold: (page: Page): Locator => page.locator("#purse-gold"),
};

/** 主人公の位置(ワールドの座標)。町でだけ書かれる。 */
export async function readSpot(page: Page): Promise<{ x: number; z: number }> {
	const body = page.locator("body");
	const x = Number(await body.getAttribute("data-player-x"));
	const z = Number(await body.getAttribute("data-player-z"));
	return { x, z };
}

/** 画面の「TURN 12」から手数を読む。 */
export async function readTurn(page: Page): Promise<number> {
	const text = (await ui.turn(page).textContent()) ?? "";
	const match = /TURN (?<turn>\d+)/u.exec(text);
	if (match?.groups?.["turn"] === undefined) throw new Error(`手数を読めません: "${text}"`);
	return Number(match.groups["turn"]);
}

/** 迷宮の中にいて、手数が表示されるまで待つ。 */
export async function expectInDungeon(page: Page, floor?: number): Promise<void> {
	await expect(ui.turn(page)).toHaveText(/^TURN \d+$/u);
	await expect(ui.placeFloor(page)).toBeVisible();
	if (floor !== undefined) await expect(ui.placeFloor(page)).toHaveText(`B${floor}F`);
}

/** 手数がちょうど `turn` になるまで待つ。 */
export async function expectTurn(page: Page, turn: number): Promise<void> {
	await expect(ui.turn(page)).toHaveText(`TURN ${turn}`);
}

/** 手数が `turn` 以上になるまで待ち、そのときの手数を返す。 */
export async function waitForTurnAtLeast(page: Page, turn: number): Promise<number> {
	await expect.poll(() => readTurn(page)).toBeGreaterThanOrEqual(turn);
	return readTurn(page);
}

/** 町で迷宮の入口の前に立っているときに、Space で迷宮に入る。 */
export async function enterDungeonFromTown(page: Page): Promise<void> {
	await expect(ui.promptMain(page)).toContainText("迷宮に入る");
	await page.keyboard.press("Space");
	await expectInDungeon(page);
}

/** 1 回押して、1 手進むまで待つ。進んだあとの手数を返す。 */
export async function stepOnce(page: Page, key: string): Promise<number> {
	const before = await readTurn(page);
	await page.keyboard.press(key);
	await expectTurn(page, before + 1);
	return before + 1;
}

/** キーを押し続けて、手数が `count` 手進むまで待ち、離す。 */
export async function holdKeyForTurns(page: Page, key: string, count: number): Promise<number> {
	const before = await readTurn(page);
	await page.keyboard.down(key);
	try {
		return await waitForTurnAtLeast(page, before + count);
	} finally {
		await page.keyboard.up(key);
	}
}

/** 描画が `count` コマ進むまで待つ(「しばらく押し続けても」を、時間でなくコマ数で待つため)。 */
export async function waitForFrames(page: Page, count: number): Promise<void> {
	await page.evaluate(
		(frames) =>
			new Promise<void>((resolve) => {
				let left = frames;
				const tick = () => {
					left -= 1;
					if (left <= 0) resolve();
					else requestAnimationFrame(tick);
				};
				requestAnimationFrame(tick);
			}),
		count,
	);
}

/** 主人公(町)の位置が、`frames` コマ続けて変わらなくなるまで待ち、止まった位置を返す。 */
export async function waitUntilStill(page: Page, frames = 8): Promise<{ x: number; z: number }> {
	let last = await readSpot(page);
	let still = 0;
	await expect
		.poll(
			async () => {
				await waitForFrames(page, 1);
				const now = await readSpot(page);
				still = now.x === last.x && now.z === last.z ? still + 1 : 0;
				last = now;
				return still;
			},
			{ timeout: 120_000, intervals: [0] },
		)
		.toBeGreaterThanOrEqual(frames);
	return last;
}

/**
 * 迷宮で Space を押す。迷宮は 1 手のあとの待ち(数コマ)のあいだ、押された Space を捨てる。
 * 遅い環境では待ちが長く、押しても効かないことがあるので、`done()` が真になるまで押し直す。
 */
async function pressSpaceUntil(page: Page, done: () => Promise<boolean>, timeout = 120_000): Promise<void> {
	await pressUntil(page, done, () => page.keyboard.press("Space"), timeout);
}

/**
 * `done()` が真になるまで、`press()` を押し直す。確かめるのは押す前に 1 回だけで、押したあとは 5 コマ待つ。
 * 5 コマ待つのは、迷宮の 1 手のあとの待ちが 3 コマだから。待てば押下は「効いた」か「捨てられて待ちが明けた」かに決まり、
 * 前の押下が処理されないうちに次を押して、余分な押下が読まれる(町に戻った直後に、もう一度迷宮に入る)ことがない。
 */
async function pressUntil(
	page: Page,
	done: () => Promise<boolean>,
	press: () => Promise<void>,
	timeout = 120_000,
	settleFrames = 5,
): Promise<void> {
	await expect(async () => {
		if (await done()) return;
		await press();
		await waitForFrames(page, settleFrames);
		expect(await done(), `押し直しても ${timeout} ミリ秒のあいだ、期待した状態にならなかった。`).toBe(true);
	}).toPass({ timeout, intervals: [0] });
}

/**
 * 会話が表示されているあいだだけ Space を押し、閉じるまで続ける(閉じたあとに押すと、住人の前なので会話を開き直す)。
 * 町は Space を毎コマ読み、待ちのあいだに捨てることがないので、押したあとは 2 コマ待てば画面に出る。
 * CI の町は毎秒 1 コマ前後で、数行の会話は 6 回前後押すので、時間切れは毎秒 1 コマでも足りる 120 秒にする。
 */
export async function closeDialogue(page: Page): Promise<void> {
	const open = (): Promise<boolean> => ui.dialogue(page).isVisible();
	await pressUntil(
		page,
		async () => !(await open()),
		() => page.keyboard.press("Space"),
		120_000,
		2,
	);
}

/** 迷宮で Space を押して待ち、手数が進んだら止める。進んだあとの手数を返す。 */
export async function waitOneTurn(page: Page): Promise<number> {
	const before = await readTurn(page);
	await pressSpaceUntil(page, async () => (await readTurn(page)) > before);
	return readTurn(page);
}

/** 迷宮の出口で Space を押し、町へ戻る。町に戻ったら押さない(押すと、もう一度迷宮に入る)。 */
export async function returnToTown(page: Page): Promise<void> {
	await expect(ui.promptSecond(page)).toContainText("町へ戻る");
	await pressSpaceUntil(page, async () => (await ui.placeName(page).textContent()) === VILLAGE_NAME);
}

/** 階段の上で Space を押し、階が変わるまで押し直す。 */
export async function descendStairs(page: Page, fromFloor: number): Promise<void> {
	await expect(ui.promptSecond(page)).toContainText("降りる");
	await pressSpaceUntil(page, async () => (await ui.placeFloor(page).textContent()) !== `B${fromFloor}F`);
}

/** ホットバーの道具を押し、数が減るまで押し直す(待ちのあいだは使えず、押しても捨てられる)。 */
export async function useHotbarItem(page: Page, label: string): Promise<void> {
	const count = page.locator(`#hotbar button[aria-label="${label}"] b`);
	const before = Number(await count.textContent());
	await pressUntil(
		page,
		async () => Number(await count.textContent()) < before,
		() => page.locator(`#hotbar button[aria-label="${label}"]`).click(),
	);
}

/** 手数が `frames` コマ続けて変わらなくなるまで待つ(押しっぱなしの繰り返しが出切ったしるし)。 */
export async function waitUntilTurnSettles(page: Page, frames = 12): Promise<number> {
	let last = await readTurn(page);
	let still = 0;
	await expect
		.poll(
			async () => {
				await waitForFrames(page, 1);
				const now = await readTurn(page);
				still = now === last ? still + 1 : 0;
				last = now;
				return still;
			},
			{ timeout: 120_000, intervals: [0] },
		)
		.toBeGreaterThanOrEqual(frames);
	return last;
}
