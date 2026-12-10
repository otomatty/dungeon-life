// セーブ → 再読み込み → 続きから。焚き火で休むと記録され、再読み込みで位置と所持金が戻る。
// サーバーに届かないときは、端末の写し(localStorage)から戻る。
import { CAMPFIRE } from "../src/client/game/map.ts";
import { expect, test } from "./fixtures.ts";
import { makeSave, openGame, readSpot, ui, waitForLoaded } from "./game.ts";

const BESIDE_CAMPFIRE = { tx: CAMPFIRE.tx, tz: CAMPFIRE.tz + 1 };

async function restAtCampfire(page: Parameters<typeof openGame>[0]): Promise<void> {
	await expect(ui.promptMain(page)).toContainText("休む");
	await page.keyboard.press("Space");
}

test("resting at the campfire saves, and a reload continues from the saved spot", async ({ page }) => {
	await openGame(page, { save: makeSave(BESIDE_CAMPFIRE, { gold: 777 }) });
	const spot = await readSpot(page);
	await expect(ui.gold(page)).toContainText("777");
	await restAtCampfire(page);
	await expect(ui.toast(page)).toHaveText("旅の記録を残しました");

	await page.reload();
	await waitForLoaded(page);
	expect(await readSpot(page)).toEqual(spot);
	await expect(ui.gold(page)).toContainText("777");
	await expect(ui.promptMain(page)).toContainText("休む");
});

test("when the server cannot be reached, the copy on the device brings the hero back", async ({ page }) => {
	await page.route("**/api/saves/**", (route) => route.abort());
	await openGame(page, { save: makeSave(BESIDE_CAMPFIRE, { gold: 555 }) });
	const spot = await readSpot(page);
	await restAtCampfire(page);
	await expect(ui.toast(page)).toHaveText("この端末に旅の記録を残しました");

	await page.reload();
	await waitForLoaded(page);
	expect(await readSpot(page)).toEqual(spot);
	await expect(ui.gold(page)).toContainText("555");
});
