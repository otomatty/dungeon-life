import { describe, expect, it, vi } from "vite-plus/test";
import { enemiesInView } from "../src/client/game/dungeon/auto.ts";
import { autoplay, playRun, type Anomaly } from "../src/client/game/dungeon/autoplay.ts";
import { DUNGEON, MOBS } from "../src/client/game/dungeon/content.ts";
import * as floor from "../src/client/game/dungeon/floor.ts";
import { Run, type Mob } from "../src/client/game/dungeon/run.ts";
import { visibleTiles } from "../src/client/game/dungeon/sight.ts";
import { forEachSeed } from "./seeds.ts";

/** A straight corridor, with the entrance at x=1 and stairs at x=4. */
function corridor(floorNumber = 1): Run {
	const run = new Run(7, floorNumber);
	const width = 6;
	const depth = 3;
	run.plan = {
		...run.plan,
		width,
		depth,
		open: Array.from({ length: width * depth }, (_, i) => i > width && i < 2 * width - 1),
		rooms: [],
		start: { tx: 1, tz: 1 },
		stairs: { tx: 4, tz: 1 },
	};
	run.mobs = [];
	run.chests = [];
	Object.assign(run.hero, run.plan.start);
	run.visible = visibleTiles(run.plan, run.hero, true);
	run.seen = [...run.visible];
	return run;
}

function slime(tx: number, tz: number): Mob {
	return { id: 1, kind: "slime", tx, tz, hp: 99, maxHp: 99, attack: 500, awake: true, energy: 100 };
}

function faceBoss(floorNumber: number): Run {
	const run = new Run(9, floorNumber);
	const boss = run.mobs.find((mob) => MOBS[mob.kind].boss);
	if (boss === undefined) throw new Error("主がいない");
	run.mobs = [boss];
	run.chests = [];
	boss.hp = 1;
	run.hero.tx = boss.tx;
	run.hero.tz = boss.tz + 1;
	run.visible = visibleTiles(run.plan, run.hero, true);
	run.seen = run.plan.open.map(Boolean);
	return run;
}

describe("画面なしの探索", () => {
	it("同じ種なら同じ結果になる", () => {
		expect(playRun(7)).toEqual(playRun(7));
	});

	it("種1〜30で異常なく探索を終える", () => {
		const anomalies: (Anomaly & { seed: number })[] = [];
		forEachSeed(30, (seed) => {
			const { anomaly } = playRun(seed);
			if (anomaly !== null) anomalies.push({ seed, ...anomaly });
		});
		expect(anomalies).toEqual([]);
	});

	it("見失った敵がいるマスを追い、部屋と通路を往復し続けない", () => {
		const report = playRun(29, { stallTurns: 50 });
		expect(report.anomaly).toBeNull();
		expect(report.deepestFloor).toBeGreaterThanOrEqual(3);
	});

	it("種17では見えていない魔物がいる通路を使って2階を抜ける", () => {
		const report = playRun(17);
		expect(report.anomaly).toBeNull();
		expect(report.deepestFloor).toBeGreaterThanOrEqual(3);
	});

	it("届かない敵しか見えなければ待たずに階段へ進む", () => {
		const run = corridor();
		run.plan = {
			...run.plan,
			depth: 4,
			open: [...run.plan.open, false, false, false, true, false, false],
			rooms: [{ ...run.plan.start, width: 4, depth: 3 }],
		};
		run.mobs = [slime(3, 3)];
		run.visible = visibleTiles(run.plan, run.hero, true);
		run.seen = [...run.visible];
		expect(enemiesInView(run)).toHaveLength(1);

		const report = autoplay(run, { maxTurns: 3 });

		expect(report.floors[0]).toEqual({ floor: 1, turns: 3, passed: true });
		expect(report.deepestFloor).toBe(2);
	});

	it("見えていない魔物が通路にいても階段へ向かい、ぶつかったら戦う", () => {
		const run = corridor();
		const mob = { ...slime(3, 1), hp: 1, attack: 0, energy: 0 };
		run.mobs = [mob];
		run.seen = run.plan.open.map(Boolean);
		const sees = run.sees.bind(run);
		vi.spyOn(run, "sees").mockImplementation((tx, tz) => {
			return !(run.floor === 1 && tx === mob.tx && tz === mob.tz) && sees(tx, tz);
		});
		expect(run.sees(mob.tx, mob.tz)).toBe(false);

		const report = autoplay(run, { maxTurns: 4 });

		expect(mob.hp).toBeLessThanOrEqual(0);
		expect(report.floors[0]).toEqual({ floor: 1, turns: 4, passed: true });
		expect(report.deepestFloor).toBe(2);
	});

	it("回復薬をパンより先に使い、指定した閾値で両方を使う", () => {
		const run = corridor();
		Object.assign(run.hero, { hp: 50, food: 35 });
		const use = vi.spyOn(run, "use");

		const report = autoplay(run, { maxTurns: 1, potionBelow: 0.7, breadAt: 35 });

		expect(use.mock.calls).toEqual([["potion"], ["bread"]]);
		expect(report).toMatchObject({ bag: { potion: 1, bread: 1 }, hp: 72, turns: 2 });
		expect(run.hero.food).toBe(70);
	});

	it("敵が見えていても巻物を読んで帰る", () => {
		const run = corridor();
		Object.assign(run.hero, { hp: 20, bag: { ...run.hero.bag, potion: 0, recall: 1 } });
		run.mobs = [slime(2, 1)];

		expect(autoplay(run)).toMatchObject({
			outcome: "escaped",
			leave: "recall",
			turns: 0,
			bag: { recall: 0 },
			floors: [{ floor: 1, turns: 0, passed: false }],
		});
	});

	it("巻物がなければ1階の入口へ歩いて帰る", () => {
		const run = corridor();
		run.step("right");
		run.hero.hp = 20;
		run.hero.bag.potion = 0;

		expect(autoplay(run)).toMatchObject({
			outcome: "escaped",
			leave: "exit",
			turns: 2,
			floors: [{ floor: 1, turns: 2, passed: false }],
		});
	});

	it("主がいる間は巻物を温存し、主を倒してから使う", () => {
		const run = faceBoss(5);
		run.hero.hp = 20;
		run.hero.bag.potion = 0;
		run.hero.bag.recall = 1;
		run.hero.food = 0;
		run.hero.bag.bread = 0;

		expect(autoplay(run)).toMatchObject({
			outcome: "escaped",
			leave: "recall",
			turns: 1,
			bag: { recall: 0 },
			floors: [{ floor: 5, turns: 1, passed: false }],
		});
		expect(run.mobs).toEqual([]);
	});

	it("帰りたければ最初の主が開いた門をくぐる", () => {
		const run = faceBoss(5);
		run.hero.food = 0;
		run.hero.bag.bread = 0;

		const report = autoplay(run);

		expect(report).toMatchObject({ outcome: "escaped", leave: "gate", deepestFloor: 5 });
		expect(report.floors).toEqual([{ floor: 5, turns: report.turns, passed: true }]);
	});

	it("引き返す設定を切ると、帰還できる状態でも最初の主の階から下りる", () => {
		const run = faceBoss(5);
		run.hero.hp = 20;
		run.hero.bag.potion = 0;
		run.hero.bag.recall = 1;
		const interact = run.interact.bind(run);
		vi.spyOn(run, "interact").mockImplementationOnce(() => {
			const moved = interact();
			run.mobs = [];
			run.hero.food = 0;
			run.hero.hp = 1;
			run.hero.bag.bread = 0;
			return moved;
		});

		const report = autoplay(run, { retreat: false });

		expect(report).toMatchObject({ outcome: "dead", leave: null, death: { type: "hunger" }, deepestFloor: 6 });
		expect(report.bag.recall).toBe(1);
		expect(report.floors).toEqual([
			{ floor: 5, turns: report.turns - 1, passed: true },
			{ floor: 6, turns: 1, passed: false },
		]);
		expect(report.floors.reduce((total, record) => total + record.turns, 0)).toBe(report.turns);
	});

	it("帰りたくても帰路がなければ次の階に進む", () => {
		const run = corridor(2);
		run.hero.hp = 20;
		run.hero.bag.potion = 0;

		expect(autoplay(run, { maxTurns: 3 })).toMatchObject({
			deepestFloor: 3,
			floors: [
				{ floor: 2, turns: 3, passed: true },
				{ floor: 3, turns: 1, passed: false },
			],
		});
	});

	it("最後の主を倒して門をくぐると踏破する", () => {
		const run = faceBoss(DUNGEON.floors);

		const report = autoplay(run);

		expect(report).toMatchObject({
			outcome: "cleared",
			leave: "gate",
			deepestFloor: DUNGEON.floors,
			anomaly: null,
		});
		expect(report.floors).toEqual([{ floor: DUNGEON.floors, turns: report.turns, passed: true }]);
		expect(run.mobs).toEqual([]);
	});

	it("満腹度が0でも、魔物の攻撃で倒れたときは魔物の種類を記録する", () => {
		const run = corridor();
		run.hero.food = 0;
		run.hero.bag.bread = 0;
		run.mobs = [slime(2, 1)];

		expect(autoplay(run)).toMatchObject({
			outcome: "dead",
			death: { type: "mob", kind: "slime" },
			diedInDark: false,
			lightRanOut: false,
			hp: 0,
		});
	});

	it("魔物の攻撃でHPが1残り、同じ手に空腹で倒れたら餓死と記録する", () => {
		const run = corridor();
		Object.assign(run.hero, { hp: 2, food: 0 });
		Object.assign(run.hero.bag, { potion: 0, bread: 0, recall: 0 });
		run.mobs = [{ ...slime(2, 1), attack: 1, energy: 0 }];

		const report = autoplay(run);

		expect(run.events.filter((event) => event.type === "strike" && event.by === 1)).toHaveLength(1);
		expect(run.events.filter((event) => event.type === "damage" && event.onHero)).toEqual([
			expect.objectContaining({ amount: 1 }),
			expect.objectContaining({ amount: 1 }),
		]);
		expect(report).toMatchObject({ outcome: "dead", death: { type: "hunger" }, turns: 1 });
	});

	it("探索中に灯りが切れ、その状態で餓死したことを記録する", () => {
		const run = corridor();
		// 次に歩いたときに灯りの残量が減るよう、あらかじめ7歩進める。
		for (let i = 0; i < 7; i++) run.step(i % 2 === 0 ? "right" : "left");
		run.hero.light = 1;
		run.hero.bag.torch = 0;
		run.hero.food = 0;
		run.hero.bag.bread = 0;
		run.hero.hp = 1;

		expect(autoplay(run, { retreat: false })).toMatchObject({
			outcome: "dead",
			death: { type: "hunger" },
			diedInDark: true,
			lightRanOut: true,
		});
	});
});

describe("探索の異常", () => {
	it("歩こうとしても手数だけが増え続けると停滞する", () => {
		const run = corridor();
		vi.spyOn(run, "step").mockImplementation(() => {
			run.wait();
			return true;
		});

		expect(autoplay(run)).toMatchObject({
			outcome: "anomaly",
			anomaly: { type: "stalled", floor: 1, turn: 300 },
		});
	});

	it("階段が壁で囲われていると先へ進めない異常になる", () => {
		const run = corridor();
		run.plan = { ...run.plan, open: run.plan.open.map((open, i) => open && i !== 9) };
		run.seen = run.plan.open.map(Boolean);

		const report = autoplay(run);
		expect(report).toMatchObject({ outcome: "anomaly", anomaly: { type: "noWayOn", floor: 1, turn: 0 } });
		expect(report.anomaly?.detail).toContain("下り階段");
	});

	it("封じられた階に門もなければ先へ進めない異常になる", () => {
		const run = corridor(5);
		run.seen = run.plan.open.map(Boolean);

		expect(autoplay(run).anomaly?.type).toBe("noWayOn");
	});

	it("進めない一歩は待機に替え、手数の上限を超えたら打ち切る", () => {
		const run = corridor();
		vi.spyOn(run, "step").mockReturnValue(false);

		expect(autoplay(run, { maxTurns: 1 })).toMatchObject({
			outcome: "anomaly",
			anomaly: { type: "tooLong", floor: 1, turn: 2 },
			turns: 2,
		});
	});

	it("一手の途中で例外が出たら、進んだ手も数えて1行の説明を返す", () => {
		const run = corridor();
		const step = run.step.bind(run);
		vi.spyOn(run, "step").mockImplementation((facing) => {
			step(facing);
			throw new Error("歩けない\n一歩目");
		});

		const report = autoplay(run);
		expect(report.anomaly?.detail).toContain("歩けない 一歩目");
		expect(report).toMatchObject({
			outcome: "anomaly",
			anomaly: { type: "exception", floor: 1, turn: 1 },
			floors: [{ floor: 1, turns: 1, passed: false }],
		});
	});

	it("探索開始時の例外も報告する", () => {
		const generate = vi.spyOn(floor, "generateFloor").mockImplementationOnce(() => {
			throw new Error("階を作れない");
		});
		try {
			const report = playRun(7);
			expect(report.anomaly?.detail).toContain("階を作れない");
			expect(report).toMatchObject({
				seed: 7,
				outcome: "anomaly",
				anomaly: { type: "exception", floor: 1, turn: 0 },
				deepestFloor: 0,
				floors: [],
			});
		} finally {
			generate.mockRestore();
		}
	});

	it("次の階の生成に失敗したら、元の階での例外として記録する", () => {
		const run = corridor();
		Object.assign(run.hero, run.plan.stairs);
		run.seen = run.plan.open.map(Boolean);
		const generate = vi.spyOn(floor, "generateFloor").mockImplementationOnce(() => {
			throw new Error("次の階を作れない");
		});
		try {
			const report = autoplay(run);

			expect(report).toMatchObject({
				outcome: "anomaly",
				anomaly: { type: "exception", floor: 1, detail: "1階 0手目 主人公(4, 1)で例外が発生した (次の階を作れない)" },
				deepestFloor: 1,
			});
			expect(report.floors).toEqual([{ floor: 1, turns: 0, passed: false }]);
		} finally {
			generate.mockRestore();
		}
	});

	const invalidStates: readonly [string, (run: Run) => void][] = [
		[
			"主人公が歩けないマス",
			(run) => {
				run.hero.tx = 0;
			},
		],
		[
			"主人公のHP",
			(run) => {
				run.hero.hp = run.hero.maxHp + 1;
			},
		],
		[
			"主人公の満腹度",
			(run) => {
				run.hero.food = -1;
			},
		],
		[
			"主人公の灯り",
			(run) => {
				run.hero.light = 101;
			},
		],
		[
			"持ち物 potion",
			(run) => {
				run.hero.bag.potion = 0.5;
			},
		],
		[
			"持ち物 bread",
			(run) => {
				run.hero.bag.bread = -1;
			},
		],
		[
			"が歩けないマス",
			(run) => {
				run.mobs = [slime(0, 1)];
			},
		],
		[
			"が別の魔物と同じマス",
			(run) => {
				run.mobs = [slime(3, 1), { ...slime(3, 1), id: 2 }];
			},
		],
		[
			"が主人公と同じマス",
			(run) => {
				run.mobs = [slime(run.hero.tx, run.hero.tz)];
			},
		],
		[
			"のHPが1未満",
			(run) => {
				run.mobs = [{ ...slime(3, 1), hp: 0 }];
			},
		],
		[
			"倒れた原因が分からない",
			(run) => {
				run.hero.hp = 0;
				run.outcome = "dead";
			},
		],
		[
			"倒れた原因が分からない",
			(run) => {
				run.hero.hp = 0;
				run.outcome = "dead";
				run.events.push(
					{ type: "strike", by: 89, towards: run.hero },
					{ type: "damage", at: run.hero, amount: 1, onHero: true },
				);
			},
		],
		[
			"倒れた原因が分からない",
			(run) => {
				run.hero.hp = 0;
				run.outcome = "dead";
				run.events.push(
					{ type: "strike", by: "hero", towards: run.hero },
					{ type: "damage", at: run.hero, amount: 1, onHero: true },
				);
			},
		],
	];

	it.each(invalidStates)("一手の直後に%s異常を検出する", (detail, invalidate) => {
		const run = corridor();
		const step = run.step.bind(run);
		vi.spyOn(run, "step").mockImplementation((facing) => {
			const acted = step(facing);
			invalidate(run);
			return acted;
		});

		const report = autoplay(run);
		expect(report.anomaly?.detail).toContain(detail);
		expect(report).toMatchObject({
			outcome: "anomaly",
			anomaly: { type: "invariant", floor: 1, turn: 1 },
			death: null,
			diedInDark: false,
		});
	});
});
