import "./style.css";
import { loadArt } from "./game/art.ts";
import { CameraPanel } from "./cameraPanel.ts";
import { TEXT } from "./game/content.ts";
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
	// The localStorage getter itself can throw, so read it inside SaveClient's guarded calls.
	const saves = new SaveClient(
		{
			getItem: (key) => window.localStorage.getItem(key),
			setItem: (key, value) => {
				window.localStorage.setItem(key, value);
			},
		},
		window.fetch.bind(window),
	);
	const [art, save] = await Promise.all([loadArt(), saves.load()]);
	const game = new Game(canvas, art, ui, input, saves, save);
	// oxlint-disable-next-line eslint/no-new -- 生成時に保存済みの設定を適用し、操作と画面回転のリスナーを登録する。
	new CameraPanel(game);
	game.start();
} catch (error) {
	console.error(error);
	ui.showError(TEXT.startupError);
}
