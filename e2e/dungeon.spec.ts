// 迷宮に入って、1 マスずつ進む。種 123 の 1 階は、入った場所(町へ戻る出口)から右へ 3 マス以上、あいている。
import { DUNGEON_ENTRANCE, tileCenter } from "../src/client/game/map.ts";
import { expect, test } from "./fixtures.ts";
import {
	enterDungeonFromTown,
	expectInDungeon,
	expectTurn,
	holdKeyForTurns,
	makeSave,
	openGame,
	readSpot,
	stepOnce,
	ui,
	waitForTurnAtLeast,
} from "./game.ts";

const SEED = 123;
const BESIDE_ENTRANCE = { tx: DUNGEON_ENTRANCE.tx - 1, tz: DUNGEON_ENTRANCE.tz };

test("the hero cannot walk onto the dungeon entrance and goes down from in front of it", async ({ page }) => {
	await openGame(page, { seed: SEED, save: makeSave(BESIDE_ENTRANCE) });
	const entrance = tileCenter(DUNGEON_ENTRANCE.tx, DUNGEON_ENTRANCE.tz);
	await page.keyboard.down("ArrowRight");
	// 入口のマスは通れない: 主人公は入口の手前の端で止まる。
	await expect
		.poll(async () => (await readSpot(page)).x)
		.toBeGreaterThan(tileCenter(BESIDE_ENTRANCE.tx, BESIDE_ENTRANCE.tz).x + 0.05);
	await page.keyboard.up("ArrowRight");
	expect((await readSpot(page)).x).toBeLessThan(entrance.x - 0.5);

	await enterDungeonFromTown(page);
	await expectInDungeon(page, 1);
	await expectTurn(page, 0);
	await expect(ui.placeName(page)).not.toHaveText("崖のふもとの村");
	await expect(ui.promptMain(page)).toContainText("探索");
	await expect(ui.promptSecond(page)).toContainText("町へ戻る");
});

test("one key press is one turn in the dungeon", async ({ page }) => {
	await openGame(page, { seed: SEED, save: makeSave(BESIDE_ENTRANCE) });
	await enterDungeonFromTown(page);
	await expectTurn(page, 0);
	expect(await stepOnce(page, "ArrowRight")).toBe(1);
	expect(await stepOnce(page, "ArrowRight")).toBe(2);
	// 向きを変えても 1 回で 1 手。
	expect(await stepOnce(page, "ArrowDown")).toBe(3);
	await expect(ui.log(page)).toContainText("Turn");
});

test("holding a key repeats the step and Space waits one turn", async ({ page }) => {
	await openGame(page, { seed: SEED, save: makeSave(BESIDE_ENTRANCE) });
	await enterDungeonFromTown(page);
	// 押した 1 手のあと、しばらく押し続けると繰り返し進む。
	const held = await holdKeyForTurns(page, "ArrowRight", 3);
	// 離したあと、Space(待つ)でも 1 手進む。
	await page.keyboard.press("Space");
	await waitForTurnAtLeast(page, held + 1);
	await expect(ui.promptSecond(page)).toContainText("待つ");
});
