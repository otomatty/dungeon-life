// 迷宮の中の遊び: 道具を使う、自動の探索と攻撃、出口から町へ戻る。種 123 の 1 階。
import { DUNGEON_ENTRANCE } from "../src/client/game/map.ts";
import { expect, test } from "./fixtures.ts";
import {
	descendStairs,
	enterDungeonFromTown,
	expectInDungeon,
	makeSave,
	openGame,
	returnToTown,
	tapKeyBetweenFrames,
	ui,
	useHotbarItem,
	waitForFrames,
} from "./game.ts";

const SEED = 123;
const FLOOR = 1;
const BESIDE_ENTRANCE = { tx: DUNGEON_ENTRANCE.tx - 1, tz: DUNGEON_ENTRANCE.tz };

test("using a bread lowers its count, and the exit takes the hero back to the village", async ({ page }) => {
	await openGame(page, { seed: SEED, floor: FLOOR, save: makeSave(BESIDE_ENTRANCE) });
	await enterDungeonFromTown(page);
	const bread = page.locator('#hotbar button[aria-label="パン"]');
	await expect(bread.locator("b")).toHaveText("2");
	await useHotbarItem(page, "パン");
	await expect(bread.locator("b")).toHaveText("1");
	await expect(ui.log(page)).toContainText("パンを食べた。");

	// 入った場所は町への出口。Space で町へ戻る。
	await returnToTown(page);
	await expect(ui.placeName(page)).toHaveText("崖のふもとの村");
	await expect(ui.toast(page)).toContainText("町へ戻った");
});

test("the large button starts exploring by itself and a direction tapped between two frames stops it", async ({
	page,
}) => {
	await openGame(page, { seed: SEED, floor: FLOOR, save: makeSave(BESIDE_ENTRANCE) });
	await enterDungeonFromTown(page);
	await expect(ui.promptMain(page)).toContainText("探索");
	await expect(ui.promptMain(page)).not.toContainText("探索中");
	await page.keyboard.press("f");
	await expect(ui.promptMain(page)).toContainText("探索中");
	await expectInDungeon(page, 1);
	await expect.poll(async () => (await ui.turn(page).textContent()) ?? "").not.toBe("TURN 0");
	// 押して離すまでがコマとコマの間に収まっても、押された向きは覚えられていて、自動が止まる。
	await tapKeyBetweenFrames(page, "ArrowLeft");
	await waitForFrames(page, 3);
	expect(await ui.promptMain(page).textContent()).not.toContain("探索中");
	await expect(ui.promptMain(page)).toContainText("探索");
});

test("exploring meets a monster, attacking beats it, and the stairs lead down to B2F", async ({ page }) => {
	test.setTimeout(420_000);
	await openGame(page, { seed: SEED, floor: FLOOR, save: makeSave(BESIDE_ENTRANCE) });
	await enterDungeonFromTown(page);
	await expectInDungeon(page, 1);

	// 探索が、魔物の見えたところで止まる。案内は「攻撃」になる。
	await page.keyboard.press("f");
	await expect(ui.promptMain(page)).toContainText("探索中");
	await expect(ui.log(page)).toContainText("魔物が現れた！ 探索を止めた。", { timeout: 180_000 });
	await expect(ui.promptMain(page)).toHaveText(/攻撃/u);
	await expect(ui.promptMain(page)).not.toContainText("攻撃中");

	// 攻撃を始め、魔物が見えなくなったら案内が「探索」に戻る。
	await page.keyboard.press("f");
	await expect(ui.promptMain(page)).toContainText("攻撃中");
	// 魔物を倒すと、記録に出る。案内は「攻撃」でなくなる。
	await expect(ui.log(page)).toContainText("を倒した。", { timeout: 180_000 });
	await expect(ui.promptMain(page)).not.toContainText("攻撃");

	// 探索を繰り返して、階段の上に着く。
	await expect(async () => {
		if (!/降りる/u.test((await ui.promptSecond(page).textContent()) ?? "")) {
			const label = (await ui.promptMain(page).textContent()) ?? "";
			if (!label.includes("中")) await page.keyboard.press("f");
		}
		await expect(ui.promptSecond(page)).toContainText("降りる", { timeout: 2000 });
	}).toPass({ timeout: 300_000, intervals: [500] });

	await descendStairs(page, 1);
	await expectInDungeon(page, 2);
	await expect(ui.placeFloor(page)).toHaveText("B2F");
});
