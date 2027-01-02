// In-game text. Kept apart from the game logic so it is easy to edit or translate.

import type { Question } from "../../shared/plan.ts";
import type { Card, WorkCard } from "./cards.ts";
import type { Material } from "./farm.ts";
import type { CameraSettings, Orientation } from "./camera.ts";
import { STORES, type StoreDef } from "./map.ts";
import type { Condition, Stop } from "./worker.ts";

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
			"手が足りなければ、下の通りの若者に声をかけてみなされ。やり方を見せれば、代わりにやってくれよう。",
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
		lines: [
			"迷宮帰りの一杯は格別だぞ。",
			"金貨は、生きて町まで持ち帰ってこそだ。倒れたら半分になっちまう。",
			"「探索」を一度押せば、あとは勝手に歩ける。魔物が見えたら止まるから、そこから先は自分で決めな。",
		],
	},
	shrineMaiden: {
		speaker: "巫女",
		lines: ["苔むす遺跡の 5 階と 10 階には、主が棲んでいます。", "主を倒すと、町へ帰る門が開くそうです。"],
	},
	youngMan: {
		speaker: "若者",
		lines: [
			"川の東の荒れ地を開いてるのは、あんたかい？",
			"手は空いてるんだ。やり方を見せてくれたら、おれが代わりにやるよ。",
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

/** The same for goods of any kind, for which there may be no name yet. */
function goodsName(item: string): string {
	const names: Readonly<Record<string, string>> = MATERIAL_NAMES;
	return names[item] ?? item;
}

const STORE_NAMES: Readonly<Record<StoreDef["kind"], string>> = { yard: "草の置き場", compost: "肥やしの山" };
/** The same on a card, where there is less room for it. */
const STORE_PLACES: Readonly<Record<StoreDef["kind"], string>> = { yard: "置き場", compost: "肥やしの山" };

/** What a card calls a building. */
function placeName(building: string): string {
	const store = STORES.find(({ id }) => id === building);
	return store === undefined ? "建物" : STORE_PLACES[store.kind];
}

const CARD_WORDS: Readonly<Record<WorkCard["do"], string>> = { reap: "刈る", put: "置く", take: "取る" };

/** What an `if` asks, with the words that lead over to the cards inside of it. */
function describeQuestion(question: Question): string {
	const place = placeName(question.building);
	if (question.is === "full") return `${place}がいっぱいなら`;
	const amount = `${place}の${goodsName(question.item)}が ${question.count}`;
	return question.is === "atLeast" ? `${amount} たまったら` : `${amount} より少なければ`;
}

/** One card of a plan, in a few words: what to do with what, how much of it, and where; or what it does with the cards inside of it. */
export function describeCard(card: Card): string {
	if (card.do === "repeat") return card.times === null ? "ずっと くり返す" : `${card.times}回 くり返す`;
	if (card.do === "if") return describeQuestion(card.when);
	const place = "building" in card.at ? placeName(card.at.building) : "荒れ地";
	return `${CARD_WORDS[card.do]} ${goodsName(card.item)}${card.count === null ? "" : ` ${card.count}`}・${place}`;
}
/** Stands before the cards that are for when what an `if` asks is not so. */
export const OTHERWISE = "そうでなければ";

/** What someone who has stopped says: what it is that somebody has to do something about. */
export function complaint(stop: Stop): string {
	if (stop.why === "lacking") return `${goodsName(stop.item)}が足りないんだ`;
	return stop.why === "full" ? "置き場がいっぱいで、置けないよ" : "あそこまで行けないよ";
}

/** Talk about work: what the hero can ask of someone who can be taught, and what they answer (docs/plan.md). */
export const WORK_TALK = {
	ask: {
		watch: "仕事を見ていてほしい",
		more: "もう少し見ていて",
		entrust: "これでお願い",
		again: "はじめから見せる",
		another: "別の仕事を見せる",
		giveUp: "やっぱり、いいよ",
		nothing: "またね",
	},
	watching: [
		"わかった、そばで見てるよ。",
		"草を刈って、置き場に置く。そんなふうに、ひととおりやって見せてくれ。終わったら声をかけてくれよ。",
	],
	watchingAgain: ["よし、はじめから見せてくれ。"],
	nothingSeen: ["まだ何も見てないよ。草を刈ったり、置き場に置いたりして見せてくれ。"],
	seen: (cards: number) => [`${cards}つ覚えたよ。この順にやればいいんだな？`],
	accepted: ["引き受けたよ。", "毎朝、この順にやるよ。困ったら手を止めて言うから、気にかけてくれ。"],
	/** How the work is getting on. */
	news: {
		working: "いま、仕事の途中なんだ。",
		stopped: "手を止めてるところだよ。",
		done: "今日のぶんは、すませたよ。また明日の朝からやるよ。",
		idle: "ひととおり見てきたけど、することがなかったよ。",
	},
	stopped: (stop: Stop) => `${complaint(stop)}。片づいたら、続きをやるよ。`,
	/** Said in passing, while they watch. */
	tooMuch: "若者「これ以上は、覚えきれないよ」",
	tooHard: "若者「岩や切り株は、おれには動かせないよ」",
} as const;

/** What is said in front of a store. */
export const STORE_TALK = {
	name: (kind: StoreDef["kind"]) => STORE_NAMES[kind],
	empty: (room: number) =>
		Number.isFinite(room) ? `何も置いていない。${room}まで置ける。` : "何も積んでいない。いくらでも積める。",
	holds: (total: number, room: number) => {
		if (!Number.isFinite(room)) return `${total}積んである。まだまだ積める。`;
		return total < room ? `${total}置いてある。あと${room - total}置ける。` : `${total}置いてある。もういっぱいだ。`;
	},
	put: (item: string, count: number) => `${goodsName(item)}を置く(${count})`,
	take: (item: string, count: number) => `${goodsName(item)}を取り出す(${count})`,
	leave: "やめる",
} as const;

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
	choose: "決める",
	/** What the hero can do at a store. */
	openStore: "見る",
	/** The heading over the cards of someone's plan. */
	plan: (name: string) => `${name}の段取り`,
	watchingPlan: (name: string) => `${name}が見ている`,
	/** Over the head of someone who can work, when nothing is the matter. */
	overHead: {
		strolling: "",
		watching: "見てるよ",
		working: "",
		stopped: "",
		done: "",
		idle: "することがないよ",
	} satisfies Record<Condition, string>,
	stopped: (count: number) => `${count}人が手を止めている`,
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
