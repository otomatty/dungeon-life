// 通しのテスト(#72): 住民に仕事を見せて任せる → 住民が働く → 困ると止まって理由を言う → 片づけると続きをやる。
// いっぱいで止まったあとは、行商人から割り符をもらい、段取りの札を直して、止まらずに回るようにする。
//
// 若者の家は荒れ地から遠いので、はじめから荒れ地のそばにいるセーブを使い、長い距離を歩かない。
import { COMPOST, DUNGEON_ENTRANCE, NPCS, tileCenter, YARD, type TilePos } from "../src/client/game/map.ts";
import { TALLY } from "../src/client/game/village.ts";
import type { Mark, Step } from "../src/shared/plan.ts";
import type { Resident, SaveData } from "../src/shared/save.ts";
import { expect, test } from "./fixtures.ts";
import {
	answer,
	choose,
	closeDialogue,
	enterDungeonFromTown,
	makeSave,
	openGame,
	returnToTown,
	readSpot,
	ui,
	waitForLoaded,
	walkUntil,
	walkUntilPrompt,
} from "./game.ts";

const YOUNG_MAN = "youngMan";
const PLAN = "plan-youngMan";
/** 道のすぐ南の荒れ地。種が同じなので、刈れる草の数は毎回同じ。 */
const FIELD = { tx: 46, tz: 23, width: 5, depth: 5 };
const REAP: Step = { do: "reap", item: "grass", count: null, at: FIELD };
const PUT: Step = { do: "put", item: "grass", count: null, at: { building: YARD.id } };

/** 刈って置き場に置き、10 たまったら肥やしの山へ運ぶのを、ずっとくり返す。 */
const ROUND: Step = {
	do: "repeat",
	times: null,
	steps: [
		REAP,
		PUT,
		{
			do: "if",
			when: { is: "atLeast", building: YARD.id, item: "grass", count: 10 },
			steps: [
				{ do: "take", item: "grass", count: 10, at: { building: YARD.id } },
				{ ...PUT, at: { building: COMPOST.id } },
			],
			otherwise: [],
		},
	],
};
const mark = (step: number): Mark => ({ step, round: 0, otherwise: false });

/** 若者が `tile` にいて、`steps` の `step` 番目の札まで来ている村。札の中にいるときは、外側からの番号を並べる。 */
function villageAtWork(
	tile: TilePos,
	{ steps, step, carried = 0, stored }: { steps: Step[]; step: number | number[]; carried?: number; stored: number },
): SaveData["village"] {
	const resident: Resident = {
		id: YOUNG_MAN,
		...tileCenter(tile.tx, tile.tz),
		facing: "up",
		home: null,
		skills: {},
		items: carried === 0 ? {} : { grass: carried },
		task: { plan: PLAN, marks: [step].flat().map((index) => mark(index)), done: 0 },
	};
	return {
		...makeSave(tile).village,
		buildings: [{ id: YARD.id, kind: YARD.kind, place: null, level: 1, work: 0, items: { grass: stored } }],
		residents: [resident],
		plans: [{ id: PLAN, steps }],
	};
}

test("the hero asks a villager to watch a job", async ({ page }) => {
	await openGame(page, { save: makeSave({ tx: 33, tz: 30 }, { facing: "up" }) });
	await expect(ui.promptMain(page)).toContainText("話す");
	await expect(ui.stopped(page)).toBeHidden();
	await choose(page, "仕事を見ていてほしい");
	await expect(page.locator("#plan-title")).toHaveText("若者が見ている");
	await expect(ui.cards(page)).toHaveCount(0);
	await expect(ui.tag(page, YOUNG_MAN)).toHaveText("見てるよ");
});

test("a villager learns a job by watching, and does it alone, also after a reload", async ({ page }) => {
	test.setTimeout(400_000);
	// 前に任せた仕事は終わっている。
	const village = villageAtWork({ tx: 49, tz: 24 }, { steps: [PUT], step: 1, stored: 4 });
	await openGame(page, { save: makeSave({ tx: 48, tz: 24 }, { facing: "right", village }) });
	await expect(ui.promptMain(page)).toContainText("話す");
	await choose(page, "別の仕事を見せる");

	await walkUntilPrompt(page, "ArrowDown", "刈る");
	await page.keyboard.press("Space");
	await expect(ui.cards(page)).toHaveText(["刈る 草・荒れ地"]);
	// 置き場は 1 マス西で、道の向こう。
	const west = tileCenter(YARD.tx, YARD.tz).x + 0.3;
	await walkUntil(page, "ArrowLeft", async () => (await readSpot(page)).x < west);
	await walkUntilPrompt(page, "ArrowUp", "見る");
	await choose(page, "草を置く(1)");
	await expect(ui.cards(page)).toHaveText(["刈る 草・荒れ地", "置く 草・置き場"]);
	await expect(ui.tag(page, YARD.id)).toHaveText("5 / 12");

	// 若者はついて来て、声の届く所に立っている。置き場から道のほうへ向き直れば話せる。
	await walkUntilPrompt(page, "ArrowRight", "話す");
	await choose(page, "これでお願い");
	await expect(page.locator("#plan")).toBeHidden();

	// 1 人で刈り始め、持っている数が頭の上に出る。
	await expect(ui.tag(page, YOUNG_MAN)).toHaveText(/^\d+$/u, { timeout: 120_000 });
	await page.reload();
	await waitForLoaded(page);
	await expect(ui.tag(page, YOUNG_MAN)).toHaveText(/^\d+$/u);
});

test("a villager brings what they have cut to the yard, and stops when it is full", async ({ page }) => {
	test.setTimeout(400_000);
	// あと 2 つ刈ると持ちきれなくなり、置き場へ行く。
	const village = villageAtWork({ tx: 48, tz: 24 }, { steps: [REAP, PUT], step: 0, carried: 8, stored: 4 });
	await openGame(page, { save: makeSave({ tx: 50, tz: 22 }, { village }) });
	await expect(ui.tag(page, YOUNG_MAN)).toHaveText("10", { timeout: 120_000 });
	// 置き場には 8 しか入らないので、残りを持ったまま止まり、理由を言う。
	await expect(ui.stopped(page)).toHaveText("1人が手を止めている", { timeout: 120_000 });
	await expect(ui.tag(page, YARD.id)).toHaveText("12 / 12");
	await expect(ui.tag(page, YOUNG_MAN)).toHaveText("置き場がいっぱいで、置けないよ2");
});

test("a villager who cannot go on waits, and goes on once the hero has put it right", async ({ page }) => {
	const village = villageAtWork({ tx: 47, tz: 23 }, { steps: [REAP, PUT], step: 1, carried: 4, stored: 12 });
	await openGame(page, { save: makeSave({ tx: 48, tz: 22 }, { facing: "left", village }) });
	await expect(ui.stopped(page)).toHaveText("1人が手を止めている");
	// 知らせを押すと、その人が画面に映る。もう 1 度押すと主人公に戻る。
	await ui.stopped(page).click();
	await expect(ui.tag(page, YOUNG_MAN)).toHaveText("置き場がいっぱいで、置けないよ4");
	await ui.stopped(page).click();

	await expect(ui.promptMain(page)).toContainText("見る");
	await choose(page, "草を取り出す(12)");
	await expect(ui.material(page, "grass")).toHaveText("12");
	await expect(ui.stopped(page)).toBeHidden();
	await expect(ui.tag(page, YARD.id)).toHaveText("4 / 12");
	await expect(ui.tag(page, YOUNG_MAN)).toHaveCount(0);
});

test("a villager who goes round and round carries the full yard over to the compost", async ({ page }) => {
	test.setTimeout(400_000);
	const village = villageAtWork({ tx: 47, tz: 23 }, { steps: [ROUND], step: [0, 1], carried: 4, stored: 8 });
	await openGame(page, { save: makeSave({ tx: 49, tz: 22 }, { village, items: { [TALLY]: 1 } }) });
	await expect(ui.tag(page, COMPOST.id)).toHaveText("10", { timeout: 120_000 });
	await expect(ui.tag(page, YARD.id)).toHaveText("2 / 12");
	await expect(ui.stopped(page)).toBeHidden();
	// 止まらずに、また刈りに行く。
	await expect(ui.tag(page, YOUNG_MAN)).toHaveText(/^\d+$/u, { timeout: 120_000 });
});

test("the peddler has the tally stick for the hero once the yard was full", async ({ page }) => {
	const village = villageAtWork({ tx: 47, tz: 23 }, { steps: [REAP, PUT], step: 1, carried: 4, stored: 12 });
	const peddler = NPCS.find(({ id }) => id === "peddler");
	if (peddler === undefined) throw new Error("行商人が NPCS にいません。");
	const inFront = { tx: peddler.tx, tz: peddler.tz + 1 };
	await openGame(page, { save: makeSave(inFront, { facing: "up", village }) });
	// 知らせを押して、囲いのそばにいる若者を映す。使われていない囲いの上には、まだ何も出ない。
	const compost = ui.tag(page, COMPOST.id);
	await expect(ui.stopped(page)).toHaveText("1人が手を止めている");
	await ui.stopped(page).click();
	await expect(ui.tag(page, YOUNG_MAN)).toHaveText("置き場がいっぱいで、置けないよ4");
	await expect(compost).toHaveCount(0);
	await ui.stopped(page).click();

	await expect(ui.promptMain(page)).toContainText("話す");
	await choose(page, "割り符を受け取る");
	await expect(ui.dialogue(page)).toBeHidden();
	await ui.stopped(page).click();
	await expect(compost).toHaveText("0");
});

test("the hero puts the cards right, and the villager goes round without stopping", async ({ page }) => {
	test.setTimeout(400_000);
	// 見せて覚えたままの 4 枚。くり返しがないので、1 回やったら終わってしまう。
	const steps: Step[] = [
		REAP,
		PUT,
		{ do: "take", item: "grass", count: 10, at: { building: YARD.id } },
		{ ...PUT, at: { building: COMPOST.id } },
	];
	const village = villageAtWork({ tx: 46, tz: 23 }, { steps, step: 4, carried: 10, stored: 2 });
	await openGame(page, { save: makeSave({ tx: 47, tz: 23 }, { facing: "left", village, items: { [TALLY]: 1 } }) });
	await expect(ui.promptMain(page)).toContainText("話す");
	await choose(page, "段取りを直す");
	const editor = page.locator("#plan-edit");
	await expect(editor).toBeVisible();
	const slots = editor.locator(".is-slot");
	await editor.getByRole("button", { name: "ずっと くり返す" }).click();
	await slots.first().click();
	await editor.getByRole("button", { name: "＋ たまったら" }).click();
	await slots.nth(3).click();
	await expect(editor.locator("#plan-edit-rows li")).toHaveText([
		"ずっと くり返す",
		"刈る 草・荒れ地",
		"置く 草・置き場",
		"置き場の草が 10 たまったら",
		"取る 草 10・置き場",
		"置く 草・肥やしの山",
	]);
	await editor.getByRole("button", { name: "これでお願い" }).click();
	await expect(editor).toBeHidden();

	// 持っている 10 を置き場に置き、たまったので 10 を山へ運んで、また刈りに行く。
	await expect(ui.tag(page, COMPOST.id)).toHaveText("10", { timeout: 120_000 });
	await expect(ui.tag(page, YARD.id)).toHaveText("2 / 12");
	await expect(ui.stopped(page)).toBeHidden();
	await expect(ui.tag(page, YOUNG_MAN)).toHaveText(/^\d+$/u, { timeout: 120_000 });
	await page.reload();
	await waitForLoaded(page);
	await expect(ui.tag(page, COMPOST.id)).toHaveText(/^[1-9]/u);
});

test("a villager walks over to another and tells them how the job is done", async ({ page }) => {
	test.setTimeout(400_000);
	// 今日のぶんをすませた若者が、村の娘のいるあたりに立っている。
	const village = villageAtWork({ tx: 28, tz: 32 }, { steps: [REAP, PUT], step: 2, carried: 7, stored: 4 });
	await openGame(page, { save: makeSave({ tx: 29, tz: 32 }, { facing: "left", village }) });
	await expect(ui.promptMain(page)).toContainText("話す");
	await answer(page, "ほかの人に教えてほしい");
	await answer(page, "村の娘");
	// 話が終わるまでは、だれも動かない。
	await expect(ui.tag(page, YOUNG_MAN)).toHaveText("教えに行くよ7");
	await closeDialogue(page);
	await expect(ui.tag(page, "youngWoman")).toHaveText("ふむふむ", { timeout: 120_000 });
	await expect(ui.tag(page, YOUNG_MAN)).toHaveText("こうやって……7");
	await expect(ui.toast(page)).toHaveText("村の娘「やり方は聞いたわ。わたしもやってみるわね」", { timeout: 180_000 });
	await expect(ui.tag(page, "youngWoman")).toHaveCount(0);
	await expect(ui.tag(page, YOUNG_MAN)).toHaveText("7");
});

test("the word of the village stays behind when the hero goes down into the dungeon", async ({ page }) => {
	const village = villageAtWork({ tx: 47, tz: 23 }, { steps: [REAP, PUT], step: 1, carried: 4, stored: 12 });
	const inFront = { tx: DUNGEON_ENTRANCE.tx - 1, tz: DUNGEON_ENTRANCE.tz };
	await openGame(page, { seed: 123, floor: 1, save: makeSave(inFront, { village }) });
	await expect(ui.stopped(page)).toHaveText("1人が手を止めている");
	await enterDungeonFromTown(page);
	await expect(ui.stopped(page)).toBeHidden();
	await returnToTown(page);
	await expect(ui.stopped(page)).toBeVisible();
});
