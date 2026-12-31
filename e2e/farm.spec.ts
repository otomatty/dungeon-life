// 荒れ地の開墾(#32)。道から草を刈り、岩をどけて、開いたマスへ歩いて入る。
import { tileCenter } from "../src/client/game/map.ts";
import { expect, test } from "./fixtures.ts";
import { makeSave, openGame, readSpot, ui } from "./game.ts";

/** 南北の畑のあいだの道。すぐ南の (48, 25) には、草の中に岩がある。 */
const ROAD = { tx: 48, tz: 24 };

test("the hero cuts the weeds, takes the rock away and walks onto the land they opened", async ({ page }) => {
	await openGame(page, { save: makeSave(ROAD) });
	await expect(page.locator("#materials")).toBeHidden();
	await expect(ui.promptMain(page)).toContainText("刈る");
	await page.keyboard.press("Space");
	await expect(ui.promptMain(page)).toContainText("どける");
	await expect(ui.material(page, "grass")).toHaveText("1");
	await expect(ui.material(page, "stone")).toHaveText("0");
	await page.keyboard.press("Space");
	await expect(ui.material(page, "stone")).toHaveText("1");
	// このマスでの仕事は終わった。前に歩けば、その奥のマスに届く。
	await expect(ui.promptMain(page)).toBeHidden();
	await page.keyboard.down("ArrowDown");
	await expect.poll(async () => (await readSpot(page)).z).toBeGreaterThan(tileCenter(48, 25).z - 0.1);
	await page.keyboard.up("ArrowDown");
	await expect(ui.promptMain(page)).toContainText("刈る");
});
