import { afterEach, beforeEach } from "vite-plus/test";
import indexHtml from "../../index.html?raw";
// 本物のページと同じ見た目にするため、本物のスタイルシートを読み込む。
import "../../src/client/style.css";

/** `index.html` の `<body>` の中身(ゲームの画面の部品)。スクリプトは読み込まない。 */
function pageBody(): string {
	const parsed = new DOMParser().parseFromString(indexHtml, "text/html");
	for (const script of parsed.querySelectorAll("script")) script.remove();
	return parsed.body.innerHTML;
}

const BODY = pageBody();

type Listener = [
	EventTarget,
	string,
	EventListenerOrEventListenerObject,
	boolean | AddEventListenerOptions | undefined,
];

/**
 * 各テストの前に本物のページと同じ DOM を作り直し、終わったら片付ける。
 * 部品は生成時に `window` へリスナーを登録するので、テストごとにそれも外す(前のテストの部品が反応しないように)。
 */
export function usePage(): void {
	const added: Listener[] = [];
	const realAdd = window.addEventListener.bind(window);

	beforeEach(() => {
		document.body.className = "";
		// テストの実行環境のページが `body` に付ける最小の高さ(画面の高さ)を外し、本物のページと同じ大きさにする。
		document.body.style.minHeight = "0";
		document.body.innerHTML = BODY;
		document.documentElement.className = "";
		window.localStorage.clear();
		window.addEventListener = (
			type: string,
			listener: EventListenerOrEventListenerObject | null,
			options?: boolean | AddEventListenerOptions,
		) => {
			if (listener === null) return;
			added.push([window, type, listener, options]);
			realAdd(type, listener, options);
		};
	});

	afterEach(() => {
		window.addEventListener = realAdd;
		for (const [target, type, listener, options] of added.splice(0))
			target.removeEventListener(type, listener, options);
		document.body.innerHTML = "";
	});
}

/** ページの要素を id で取る。なければテストを失敗させる。 */
export function byId<T extends HTMLElement>(id: string, kind: new () => T): T {
	const found = document.querySelector(`#${CSS.escape(id)}`);
	if (!(found instanceof kind)) throw new Error(`要素 #${id} に ${kind.name} が必要です。`);
	return found;
}

/** 要素が画面に見えているか(`hidden` や CSS で隠れていないか)。 */
export function isVisible(id: string): boolean {
	return byId(id, HTMLElement).checkVisibility();
}
