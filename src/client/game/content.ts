// In-game text. Kept apart from the game logic so it is easy to edit or translate.

import type { Material } from "../../shared/save.ts";
import type { CameraSettings, Orientation } from "./camera.ts";

export interface Conversation {
	speaker: string;
	lines: readonly string[];
}

export const CONVERSATIONS: Record<string, Conversation> = {
	townswoman: {
		speaker: "村の女性",
		lines: [
			"ようこそ、崖のふもとの村へ。",
			"水は、橋のたもとで川からくむの。山の雪どけ水なのよ。",
			"夜になると街灯と家の窓に明かりがともるわ。右上のボタンで昼と夜を切り替えてごらんなさい。",
		],
	},
	chief: {
		speaker: "村長",
		lines: [
			"この村は、北の崖に守られて百年になる。",
			"川の東には、去った者の空き家がある。まわりは荒れ地のままじゃ。",
			"荒れ地のきわに立って、草を刈り、岩や切り株をどけてみなされ。少しずつ土地が開ける。",
		],
	},
	merchant: {
		speaker: "商人",
		lines: ["いらっしゃい！ ……と言いたいところだが、荷がまだ届かなくてね。", "橋を渡ってくる荷馬車を待っているんだ。"],
	},
	fisher: {
		speaker: "漁師",
		lines: ["この桟橋は、よく釣れるんだ。", "川は深い。渡るなら必ず橋を使うんだぞ。"],
	},
	child: {
		speaker: "子ども",
		lines: ["お花をつんでるの。", "赤いのと白いの、どっちが好き？"],
	},
	peddler: {
		speaker: "旅の行商人",
		lines: ["焚き火にあたっていくといい。", "火のそばで休めば、旅の記録が残るよ。"],
	},
	innkeeper: {
		speaker: "酒場の主人",
		lines: ["迷宮帰りの一杯は格別だぞ。", "金貨は、生きて町まで持ち帰ってこそだ。倒れたら半分になっちまう。"],
	},
	shrineMaiden: {
		speaker: "巫女",
		lines: ["苔むす遺跡の 5 階と 10 階には、主が棲んでいます。", "主を倒すと、町へ帰る門が開くそうです。"],
	},
	youngMan: {
		speaker: "若者",
		lines: [
			"迷宮では「探索」を一度押せば、あとは勝手に歩いてくれるんだ。",
			"魔物が見えたら止まるから、そこから先は自分で決めるといい。",
		],
	},
	youngWoman: {
		speaker: "村の娘",
		lines: ["松明の灯りが尽きると、すぐそばしか見えなくなるの。", "予備の松明は、宝箱から出てくることもあるわ。"],
	},
	oldWoman: {
		speaker: "おばあさん",
		lines: ["お腹がすくと力が出ないよ。パンを忘れずにね。", "宝箱に化けた魔物もいるそうじゃ。気をつけるんだよ。"],
	},
};

/** What the hero gathers while clearing the wasteland. */
export const MATERIAL_NAMES: Readonly<Record<Material, string>> = { grass: "草", stone: "石", wood: "木" };

export const TEXT = {
	startupError: "ゲームを開始できませんでした。ページを読み込み直すか、別のブラウザでお試しください。",
	townName: "崖のふもとの村",
	bag: "持ち物",
	helpTown: "移動  WASD / 矢印キー",
	helpDungeon: "移動  WASD / 矢印キー\n道具  1〜4　持ち物  I",
	/** The large button underground: what the hero will keep doing once it is pressed. */
	auto: { attack: "攻撃", explore: "探索" },
	/** The same button while they are at it; pressing it again stops them. */
	autoRunning: { attack: "攻撃中", explore: "探索中" },
	autoEnemy: "魔物が現れた！ 探索を止めた。",
	autoExplored: "この階は調べ終えた。",
	autoLowHp: "HPが減ったので手を止めた。",
	talk: "話す",
	next: "次へ",
	rest: "休む",
	/** What the hero does to the wasteland in front of them. */
	jobs: { cut: "刈る", remove: "どける" },
	gathered: (material: Material) => `${MATERIAL_NAMES[material]} +1`,
	toNight: "夜にする",
	toDay: "昼にする",
	savedToServer: "旅の記録を残しました",
	savedToDevice: "この端末に旅の記録を残しました",
	loaded: "旅の続きから再開します",
	enterDungeon: "迷宮に入る",
	wait: "待つ",
	descend: "降りる",
	leave: "町へ戻る",
	gate: "帰還する",
	escaped: (gold: number) => `町へ戻った。${gold}Gを持ち帰った。`,
	cleared: (gold: number) => `苔むす遺跡を踏破した！ ${gold}Gを持ち帰った。`,
	dead: (gold: number) => `力尽きて町へ運ばれた。道具を失い、持ち帰れたのは${gold}Gだけだった。`,
} as const;

export const CAMERA_TEXT = {
	labels: { pitch: "角度", distance: "距離", fov: "画角", blur: "ぼかし", focusRange: "ピント幅" },
	presets: { standard: "標準", close: "近め", overhead: "見下ろし", low: "ローアングル", far: "見渡し" },
	copy: "値をコピー",
	copied: "コピーしました",
	selectText: "上の文字を選択してください",
	reset: "初期値に戻す",
	close: "閉じる",
} as const;

/** One line of text with every value, for sharing a setting someone likes. */
export function describeCamera(settings: CameraSettings, orientation: Orientation): string {
	const screen = orientation === "portrait" ? "縦画面" : "横画面";
	return `${screen}: 角度 ${settings.pitch}° / 距離 ${settings.distance} / 画角 ${settings.fov}° / ぼかし ${settings.blur} / ピント幅 ${settings.focusRange}`;
}
