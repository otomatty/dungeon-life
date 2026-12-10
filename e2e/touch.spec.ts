// 縦に持ったタッチ端末: ページが横向きに回り、方向パッドと 2 つのボタンで遊べる。
import { NPCS } from "../src/client/game/map.ts";
import { expect, test } from "./fixtures.ts";
import { makeSave, openGame, readSpot, ui } from "./game.ts";

test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 640 } });

const TOWNSWOMAN = NPCS.find((npc) => npc.id === "townswoman");

test("the page turns sideways and shows the touch controls", async ({ page }) => {
	await openGame(page);
	await expect(page.locator("html")).toHaveClass(/is-turned/u);
	await expect(page.locator("#dpad")).toBeVisible();
	await expect(page.locator("#touch-action")).toBeVisible();
	await expect(page.locator("#keys")).toBeHidden();
});

test("the direction pad walks the hero and the large button talks", async ({ page }) => {
	if (TOWNSWOMAN === undefined) throw new Error("村の女性が NPCS にいません");
	await openGame(page, { save: makeSave({ tx: TOWNSWOMAN.tx, tz: TOWNSWOMAN.tz + 3 }) });
	const start = await readSpot(page);
	const box = await page.locator("#dpad").boundingBox();
	if (box === null) throw new Error("方向パッドが見えません");
	const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	// ページは 90 度回っているので、画面の右がゲームの上になる。
	await page.mouse.move(middle.x, middle.y);
	await page.mouse.down();
	await page.mouse.move(middle.x + box.width / 3, middle.y);
	await expect.poll(async () => (await readSpot(page)).z).toBeLessThan(start.z - 0.5);
	// 住人の前まで来て、大きいボタンの案内が「話す」になったら離す。
	await expect(ui.promptMain(page)).toContainText("話す");
	await page.mouse.up();
	await page.locator("#touch-action").tap();
	await expect(ui.dialogue(page)).toBeVisible();
});
