// セーブ → 再読み込み → 続きから。焚き火で休むと記録され、再読み込みで位置と所持金が戻る。
// サーバーに届かないときは、端末の写し(localStorage)から戻る。
import { CAMPFIRE, PLAYER_START, tileCenter } from "../src/client/game/map.ts";
import { expect, test } from "./fixtures.ts";
import { LOCAL_SAVE_KEY, makeSave, openGame, readSpot, ui, waitForLoaded, waitUntilStill } from "./game.ts";

const BESIDE_CAMPFIRE = { tx: CAMPFIRE.tx, tz: CAMPFIRE.tz + 1 };

/** 道の南の (48, 25) だけを開いた土地。 */
const OPENED = { tx: 48, tz: 25 };
const OPENED_LAND = [...Array.from({ length: OPENED.tz }, () => ""), `${".".repeat(OPENED.tx)}o`];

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

async function restAtCampfire(page: GamePage): Promise<void> {
	await expect(ui.promptMain(page)).toContainText("休む");
	await page.keyboard.press("Space");
}

test("resting at the campfire saves, and a reload continues from the saved spot", async ({ page }) => {
	const cleared = { land: OPENED_LAND, materials: { grass: 12, stone: 3, wood: 0 } };
	await openGame(page, { save: makeSave(BESIDE_CAMPFIRE, { gold: 777, ...cleared }) });
	const spot = await walkAside(page);
	await restAtCampfire(page);
	await expect(ui.toast(page)).toHaveText("旅の記録を残しました");

	// 端末の写しを消す。戻ってくる位置と所持金は、サーバーのものだけになる。
	await page.evaluate((key) => {
		window.localStorage.removeItem(key);
	}, LOCAL_SAVE_KEY);
	await page.reload();
	await waitForLoaded(page);
	expect(await readSpot(page)).toEqual(spot);
	await expect(ui.gold(page)).toContainText("777");
	await expect(ui.material(page, "grass")).toHaveText("12");
	await expect(ui.material(page, "stone")).toHaveText("3");
	await expect(ui.promptMain(page)).toContainText("休む");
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
	await openGame(page, { save: makeSave(OPENED, { land: OPENED_LAND, materials: { grass: 1, stone: 1, wood: 0 } }) });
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
