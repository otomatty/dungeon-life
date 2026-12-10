import "./style.css";
import { loadArt } from "./game/art.ts";
import { CameraPanel } from "./cameraPanel.ts";
import { Game } from "./game/Game.ts";
import { Input } from "./game/input.ts";
import { SaveClient } from "./save/SaveClient.ts";
import { watchScreen } from "./screen.ts";
import { Ui } from "./ui.ts";

// Phones are played on their side: turn the page if the phone is upright, and tell the game when that changes.
watchScreen(() => {
	window.dispatchEvent(new Event("resize"));
});

const ui = new Ui();

try {
	const canvas = document.querySelector("#game");
	if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Missing game canvas");

	const input = new Input({
		pad: ui.pad,
		mainButton: ui.mainButton,
		secondButton: ui.secondButton,
	});
	const game = new Game(canvas, await loadArt(), ui, input, new SaveClient());
	// oxlint-disable-next-line eslint/no-new -- 生成時に保存済みの設定を適用し、操作と画面回転のリスナーを登録する。
	new CameraPanel(game);
	await game.start();
} catch (error) {
	console.error(error);
	ui.showError("ゲームを開始できませんでした。ページを読み込み直すか、別のブラウザでお試しください。");
}
