// セーブ → 再読み込み → 続きから。焚き火で休むと記録され、再読み込みで位置と所持金が戻る。
// 休まなくても、ページを離れるときと 1 分ごとに記録される。サーバーに届かないときは、端末の写し(localStorage)から戻る。
import { CAMPFIRE, PLAYER_START, tileCenter } from "../src/client/game/map.ts";
import { parseSaveData } from "../src/shared/save.ts";
import grownVillage from "../test/saves/v4.json" with { type: "json" };
import { expect, test } from "./fixtures.ts";
import {
	LOCAL_SAVE_KEY,
	makeSave,
	openGame,
	PLAYER_ID_KEY,
	readSpot,
	ui,
	waitForLoaded,
	waitUntilStill,
} from "./game.ts";

const BESIDE_CAMPFIRE = { tx: CAMPFIRE.tx, tz: CAMPFIRE.tz + 1 };

/** 道の南の (48, 25) だけを開いた土地。 */
const OPENED = { tx: 48, tz: 25 };
const OPENED_GROUND = [...Array.from({ length: OPENED.tz }, () => ""), `${".".repeat(OPENED.tx)}o`];
const OPENED_LAND = { ground: OPENED_GROUND, crops: [], growth: [], soil: [] };

type GamePage = Parameters<typeof openGame>[0];

/** 右へ少し歩いて止まり、最初の位置と違う場所に立つ。止まった位置を返す。 */
async function walkAside(page: GamePage): Promise<{ x: number; z: number }> {
	const before = await readSpot(page);
	await page.keyboard.down("ArrowRight");
	try {
		await expect.poll(async () => (await readSpot(page)).x).toBeGreaterThan(before.x + 0.3);
	} finally {
		await page.keyboard.up("ArrowRight");
	}
	const stopped = await waitUntilStill(page);
	expect(stopped.x).not.toBeCloseTo(before.x, 1);
	return stopped;
}

/** サーバーに残っているセーブ。なければ null。 */
async function storedOnServer(page: GamePage): Promise<unknown> {
	const id = await page.evaluate((key) => window.localStorage.getItem(key), PLAYER_ID_KEY);
	const response = await page.request.get(`/api/saves/${id ?? ""}`);
	const body: unknown = await response.json();
	return typeof body === "object" && body !== null && "save" in body ? body.save : null;
}

/** 端末の写しにある、谷の種。 */
async function seedOnDevice(page: GamePage): Promise<number> {
	const text = await page.evaluate((key) => window.localStorage.getItem(key), LOCAL_SAVE_KEY);
	const save = parseSaveData(JSON.parse(text ?? "null"));
	if (save === null) throw new Error("端末にセーブの写しがありません");
	return save.seed;
}

/** 次にページを開くとき、端末の写しを先に消す(ページを離れるときにも写しは書かれるので、開く側で消す)。 */
async function forgetDeviceCopy(page: GamePage): Promise<void> {
	await page.addInitScript((key) => {
		window.localStorage.removeItem(key);
	}, LOCAL_SAVE_KEY);
}

async function restAtCampfire(page: GamePage): Promise<void> {
	await expect(ui.promptMain(page)).toContainText("休む");
	await page.keyboard.press("Space");
}

test("resting at the campfire saves, and a reload continues from the saved spot", async ({ page }) => {
	const cleared = { land: OPENED_LAND, items: { grass: 12, stone: 3 } };
	await openGame(page, { save: makeSave(BESIDE_CAMPFIRE, { gold: 777, ...cleared }) });
	const spot = await walkAside(page);
	await restAtCampfire(page);
	await expect(ui.toast(page)).toHaveText("旅の記録を残しました");

	// 端末の写しを消すので、戻ってくる位置と所持金は、サーバーのものだけになる。
	await forgetDeviceCopy(page);
	await page.reload();
	await waitForLoaded(page);
	expect(await readSpot(page)).toEqual(spot);
	await expect(ui.gold(page)).toContainText("777");
	await expect(ui.material(page, "grass")).toHaveText("12");
	await expect(ui.material(page, "stone")).toHaveText("3");
	await expect(ui.promptMain(page)).toContainText("休む");
});

test("a village that has grown is kept to the last detail", async ({ page }) => {
	const grown = parseSaveData(grownVillage);
	if (grown === null) throw new Error("見本のセーブを読めません");
	const { version: _version, player: _player, ...village } = grown;
	const land = { ...village.land, ground: OPENED_GROUND };
	await openGame(page, { save: makeSave(BESIDE_CAMPFIRE, { ...village, land }) });
	await restAtCampfire(page);
	await expect(ui.toast(page)).toHaveText("旅の記録を残しました");
	const kept = parseSaveData(await storedOnServer(page));
	expect(kept?.playTimeSec).toBeGreaterThanOrEqual(village.playTimeSec);
	expect(kept).toMatchObject({ ...village, land, playTimeSec: kept?.playTimeSec, time: { day: village.time.day } });
});

test("land opened just before leaving the page is still open afterwards", async ({ page }) => {
	await openGame(page, { save: makeSave({ tx: OPENED.tx, tz: OPENED.tz - 1 }) });
	await expect(ui.promptMain(page)).toContainText("刈る");
	await page.keyboard.press("Space");
	await expect(ui.promptMain(page)).toContainText("どける");
	await page.reload();
	await waitForLoaded(page);
	await expect(ui.promptMain(page)).toContainText("どける");
	await expect(ui.material(page, "grass")).toHaveText("1");
});

test("the game saves by itself every minute in the village", async ({ page }) => {
	await page.clock.install();
	await openGame(page, { save: makeSave(BESIDE_CAMPFIRE, { gold: 246 }) });
	expect(await storedOnServer(page)).toBeNull();
	await page.clock.fastForward(60_000);
	await expect.poll(() => storedOnServer(page)).toMatchObject({ gold: 246 });
	// 知らせは出さない。
	await expect(ui.toast(page)).not.toHaveText("旅の記録を残しました");
});

test("a new game gets a valley of its own and goes on in the same one", async ({ page }) => {
	await openGame(page);
	// 端末の写しは、前のページを離れるときに書かれたもの。
	await page.reload();
	await waitForLoaded(page);
	const seed = await seedOnDevice(page);
	await page.reload();
	await waitForLoaded(page);
	expect(await seedOnDevice(page)).toBe(seed);
	expect(seed).not.toBe(makeSave(BESIDE_CAMPFIRE).seed);
});

test("when the server cannot be reached, the copy on the device brings the hero back", async ({
	page,
	consoleErrors,
}) => {
	consoleErrors.allow(
		/Failed to load resource: net::ERR_FAILED \(.*\/api\/saves\//u,
		"セーブの API に届かない場合を確かめるので、わざと通信を切っている。ブラウザーが失敗を記録するだけで、ゲームは端末の写しで続く。",
	);
	await page.route("**/api/saves/**", (route) => route.abort());
	await openGame(page, { save: makeSave(BESIDE_CAMPFIRE, { gold: 555 }) });
	const spot = await walkAside(page);
	await restAtCampfire(page);
	await expect(ui.toast(page)).toHaveText("この端末に旅の記録を残しました");

	await page.reload();
	await waitForLoaded(page);
	expect(await readSpot(page)).toEqual(spot);
	await expect(ui.gold(page)).toContainText("555");
});

test("a hero saved on land they had opened stands there again", async ({ page }) => {
	await openGame(page, { save: makeSave(OPENED, { land: OPENED_LAND, items: { grass: 1, stone: 1 } }) });
	await expect(ui.material(page, "stone")).toHaveText("1");
	const spot = await readSpot(page);
	expect(spot.x).toBeCloseTo(tileCenter(OPENED.tx, OPENED.tz).x);
	expect(spot.z).toBeCloseTo(tileCenter(OPENED.tx, OPENED.tz).z);
});

test("a hero saved where nobody can walk to any more starts at the empty house", async ({ page }) => {
	// 地図が変わる前のセーブなど。(60, 9) は川の東の林で、立てるが、歩いては行けない。
	const cutOff = { tx: 60, tz: 9 };
	await openGame(page, { save: makeSave(cutOff, { gold: 321 }) });
	await expect(ui.gold(page)).toContainText("321");
	const spot = await readSpot(page);
	expect(spot.x).toBeCloseTo(PLAYER_START.x);
	expect(spot.z).toBeCloseTo(PLAYER_START.z);
	expect(spot.z).not.toBeCloseTo(tileCenter(cutOff.tx, cutOff.tz).z);
});
