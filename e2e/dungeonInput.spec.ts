// 迷宮で 1 手のあとの待ちのあいだに押した Space と道具が、取りこぼされないこと。種 123 の 1 階。
import { DUNGEON_ENTRANCE } from "../src/client/game/map.ts";
import { expect, test } from "./fixtures.ts";
import {
	enterDungeonFromTown,
	expectTurn,
	makeSave,
	openGame,
	pressDuringTurnPause,
	stepOnce,
	ui,
	VILLAGE_NAME,
	waitForFrames,
} from "./game.ts";

const SEED = 123;
const FLOOR = 1;
const BESIDE_ENTRANCE = { tx: DUNGEON_ENTRANCE.tx - 1, tz: DUNGEON_ENTRANCE.tz };

test("a Space pressed during the pause after a turn waits a turn, and at the exit goes back to the village once", async ({
	page,
}) => {
	await openGame(page, { seed: SEED, floor: FLOOR, save: makeSave(BESIDE_ENTRANCE) });
	await enterDungeonFromTown(page);
	await stepOnce(page, "ArrowRight");
	// 1 歩のあとの待ちのあいだに押した Space は、覚えられて次の 1 手(待つ)になる。
	await pressDuringTurnPause(page, "ArrowRight", { key: "Space" });
	await expectTurn(page, 3);
	await stepOnce(page, "ArrowLeft");
	// 出口に戻った次の 1 手で、覚えていた Space により町へ戻る。
	await pressDuringTurnPause(page, "ArrowLeft", { key: "Space" });
	await expect(ui.placeName(page)).toHaveText(VILLAGE_NAME);
	await expect(ui.toast(page)).toContainText("町へ戻った");
	// 覚えていた Space で、もう一度迷宮に入らない。
	await waitForFrames(page, 10);
	await expect(ui.placeName(page)).toHaveText(VILLAGE_NAME);
});

test("an item pressed during the pause after a turn is used on the next turn", async ({ page }) => {
	await openGame(page, { seed: SEED, floor: FLOOR, save: makeSave(BESIDE_ENTRANCE) });
	await enterDungeonFromTown(page);
	const bread = page.locator('#hotbar button[aria-label="パン"]');
	await expect(bread.locator("b")).toHaveText("2");
	await pressDuringTurnPause(page, "ArrowRight", { click: '#hotbar button[aria-label="パン"]' });
	await expect(bread.locator("b")).toHaveText("1");
	await expectTurn(page, 2);
	await expect(ui.log(page)).toContainText("パンを食べた。");
});
