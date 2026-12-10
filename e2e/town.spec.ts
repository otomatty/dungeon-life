// 通しのテスト(#14): 実際のブラウザーで、起動から遊べることを確かめる。
//
// 足していない筋書き: 「住民に段取りを教える → 働く → 売る → 建てる」(#72)。コードがまだ無いので、できたらここに足す。
//
// 書き方の決まり:
// - 待つときは時間ではなく画面の状態を待つ(ソフトウェア描画は遅い)。
// - 迷宮に入るテストは、種(?seed=)と階(?floor=)を固定する。
// - 長い距離は歩かない。セーブで主人公を目的の場所の前に置く(`openGame` の `save`)。
// - コンソールにエラーが出たら、`fixtures.ts` がテストを失敗にする。
import { NPCS, tileCenter } from "../src/client/game/map.ts";
import { expect, test } from "./fixtures.ts";
import { makeSave, openGame, readSpot, ui, waitForFrames } from "./game.ts";

const TOWNSWOMAN = NPCS.find((npc) => npc.id === "townswoman");

test("a new game starts in the village and the hero can walk around", async ({ page }) => {
	await openGame(page);
	await expect(ui.placeName(page)).toHaveText("崖のふもとの村");
	const start = await readSpot(page);
	await page.keyboard.down("ArrowLeft");
	await expect.poll(async () => (await readSpot(page)).x).toBeLessThan(start.x - 1);
	await page.keyboard.up("ArrowLeft");
});

test("the hero cannot walk into water", async ({ page }) => {
	// (21, 24) の北の (21, 23) は水。
	await openGame(page, { save: makeSave({ tx: 21, tz: 24 }) });
	const before = await readSpot(page);
	const shore = tileCenter(21, 24).z - 0.5;
	await page.keyboard.down("ArrowUp");
	await expect.poll(async () => (await readSpot(page)).z).toBeLessThan(before.z - 0.1);
	// 水のマスの手前まで来たら、さらに押し続けても入らない。
	await expect.poll(async () => (await readSpot(page)).z).toBeLessThan(shore + 0.4);
	await waitForFrames(page, 10);
	expect((await readSpot(page)).z).toBeGreaterThan(shore);
	await page.keyboard.up("ArrowUp");
});

test("the hero talks to a villager and the talk ends", async ({ page }) => {
	if (TOWNSWOMAN === undefined) throw new Error("村の女性が NPCS にいません");
	await openGame(page, { save: makeSave({ tx: TOWNSWOMAN.tx, tz: TOWNSWOMAN.tz + 1 }) });
	await expect(ui.promptMain(page)).toContainText("話す");
	await page.keyboard.press("Space");
	await expect(ui.dialogue(page)).toBeVisible();
	await expect(page.locator("#dialogue-speaker")).toHaveText("村の女性");
	await expect(page.locator("#dialogue-text")).toHaveText("ようこそ、崖のふもとの村へ。");
	// 文字送りの途中の 1 回と、次の行へ進む 1 回で、1 行が進む。表示が閉じるまで押す。
	await expect(async () => {
		await page.keyboard.press("Space");
		await expect(ui.dialogue(page)).toBeHidden({ timeout: 1000 });
	}).toPass({ timeout: 20_000 });
	await expect(ui.dialogue(page)).toBeHidden();
	await expect(ui.promptMain(page)).toContainText("話す");
});
