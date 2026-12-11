import type { Facing } from "../../../shared/save.ts";
import { enemiesInView, stepTowards } from "./auto.ts";
import { ITEM_KINDS, type ItemKind, type MobKind } from "./content.ts";
import { isOpen, type Pos } from "./floor.ts";
import { Run, type Mob } from "./run.ts";

export interface AutoplayOptions {
	/** この手数を超えたら打ち切って異常にする。既定 20000。 */
	maxTurns?: number;
	/** この手数のあいだ何も進まなければ異常にする。既定 300。 */
	stallTurns?: number;
	/** HP がこの割合を下回ったら回復薬を使う。既定 0.4。 */
	potionBelow?: number;
	/** 満腹度がこの値以下ならパンを食べる。既定 30。 */
	breadAt?: number;
	/** 引き返す判断をするか。false なら倒れるか踏破するまで下り続ける。既定 true。 */
	retreat?: boolean;
}

export type DeathCause = { type: "mob"; kind: MobKind } | { type: "hunger" };
export type Leave = "exit" | "gate" | "recall";

export type AnomalyType = "stalled" | "noWayOn" | "tooLong" | "exception" | "invariant";
export interface Anomaly {
	type: AnomalyType;
	floor: number;
	turn: number;
	/** 人が読む説明(日本語)。例外ならメッセージ。 */
	detail: string;
}

export interface FloorRecord {
	floor: number;
	/** この階で使った手数。 */
	turns: number;
	/** この階を抜けた(階段を下りた、または主を倒して門をくぐった)。 */
	passed: boolean;
}

export interface RunReport {
	seed: number;
	outcome: "cleared" | "escaped" | "dead" | "anomaly";
	leave: Leave | null;
	death: DeathCause | null;
	diedInDark: boolean;
	lightRanOut: boolean;
	deepestFloor: number;
	floors: FloorRecord[];
	turns: number;
	bag: Record<ItemKind, number>;
	gold: number;
	hp: number;
	anomaly: Anomaly | null;
}

type Policy = Required<Pick<AutoplayOptions, "potionBelow" | "breadAt" | "retreat">>;

interface Route {
	lastEnemy: Pos | null;
	pursuitTrail: Set<number>;
	leave: Leave | null;
}

function at(pos: Pos, tx: number, tz: number): boolean {
	return pos.tx === tx && pos.tz === tz;
}

function visibleMobAt(run: Run, tx: number, tz: number): Mob | undefined {
	return run.sees(tx, tz) ? run.mobAt(tx, tz) : undefined;
}

function passable(run: Run, tx: number, tz: number): boolean {
	return isOpen(run.plan, tx, tz) && run.chestAt(tx, tz) === undefined && visibleMobAt(run, tx, tz) === undefined;
}

function walk(run: Run, facing: Facing) {
	if (!run.step(facing)) run.wait();
}

function pursue(run: Run, facing: Facing, route: Route) {
	const { tx, tz } = run.hero;
	walk(run, facing);
	if (!at(run.hero, tx, tz)) route.pursuitTrail.add(tz * run.plan.width + tx);
}

type Way = "stairs" | "gate" | "exit";
const WAY_NAMES: Record<Way, string> = { stairs: "下り階段", gate: "帰還の門", exit: "入口" };

function useWay(run: Run, target: Pos, way: Way, route: Route): string | null {
	if (run.spot === way) {
		run.interact();
		if (way !== "stairs") route.leave = way;
		return null;
	}
	const clear = (tx: number, tz: number) => passable(run, tx, tz);
	const facing = stepTowards(run, (tx, tz) => at(target, tx, tz) && clear(tx, tz), clear);
	if (facing === null) return `「${WAY_NAMES[way]}」(${target.tx}, ${target.tz})に着けない`;
	walk(run, facing);
	return null;
}

function tryAttack(run: Run, enemies: readonly Mob[], route: Route): boolean {
	if (enemies.length === 0) return false;
	const facing = stepTowards(
		run,
		(tx, tz) => {
			if (!enemies.some((mob) => at(mob, tx, tz))) return false;
			// Copy the position before the turn, since the monster can move during it.
			route.pursuitTrail.clear();
			route.lastEnemy = { tx, tz };
			return true;
		},
		(tx, tz) => passable(run, tx, tz),
	);
	if (facing === null) return false;
	pursue(run, facing, route);
	return true;
}

function explore(run: Run): Facing | null {
	return stepTowards(
		run,
		(tx, tz) => {
			if (!isOpen(run.plan, tx, tz)) return false;
			if (run.seen[tz * run.plan.width + tx] !== true) return true;
			const chest = run.chestAt(tx, tz);
			if (chest !== undefined && !chest.opened) return true;
			const mob = visibleMobAt(run, tx, tz);
			return mob?.kind === "mimic" && !mob.awake;
		},
		(tx, tz) => passable(run, tx, tz),
	);
}

function chaseStep(run: Run, target: Pos, trail: ReadonlySet<number>): Facing | null {
	if (run.sees(target.tx, target.tz)) return null;
	const goal = (tx: number, tz: number) => at(target, tx, tz);
	const clear = (tx: number, tz: number) => passable(run, tx, tz);
	// Prefer to continue a detour if the obstruction that caused it has dropped out of sight.
	const forward = (tx: number, tz: number) => !trail.has(tz * run.plan.width + tx) && clear(tx, tz);
	return stepTowards(run, goal, forward) ?? stepTowards(run, goal, clear);
}

/** Runs one policy decision and returns a reason if the way on is unreachable. */
function takeTurn(run: Run, policy: Policy, route: Route): string | null {
	const { hero, plan } = run;
	if (hero.hp < hero.maxHp * policy.potionBelow && hero.bag.potion > 0) {
		run.use("potion");
		return null;
	}
	if (hero.food <= policy.breadAt && hero.bag.bread > 0) {
		run.use("bread");
		return null;
	}

	const wantsHome =
		policy.retreat &&
		((hero.bag.potion === 0 && hero.hp < hero.maxHp * 0.5) || (hero.food === 0 && hero.bag.bread === 0));
	if (wantsHome && hero.bag.recall > 0 && (!plan.boss || run.gate !== null)) {
		run.use("recall");
		route.leave = "recall";
		return null;
	}

	if (tryAttack(run, enemiesInView(run), route)) return null;
	if (wantsHome) {
		if (run.gate !== null) return useWay(run, run.gate, "gate", route);
		if (run.floor === 1) return useWay(run, plan.start, "exit", route);
	}

	if (route.lastEnemy !== null) {
		const facing = chaseStep(run, route.lastEnemy, route.pursuitTrail);
		if (facing !== null) {
			pursue(run, facing, route);
			return null;
		}
		route.lastEnemy = null;
	}

	const facing = explore(run);
	if (facing !== null) {
		walk(run, facing);
		return null;
	}
	if (run.stairsOpen) return useWay(run, plan.stairs, "stairs", route);
	if (run.gate !== null) return useWay(run, run.gate, "gate", route);
	return "先へ進める下り階段も帰還の門もない";
}

function progress(run: Run): string {
	return [
		run.floor,
		run.seen.filter(Boolean).length,
		run.mobs.length,
		run.mobs.reduce((sum, mob) => sum + mob.hp, 0),
		run.chests.filter((chest) => chest.opened).length,
		ITEM_KINDS.reduce((sum, kind) => sum + run.hero.bag[kind], 0),
	].join(",");
}

function inRange(value: number, max: number): boolean {
	return value >= 0 && value <= max;
}

function invalidState(run: Run): string | null {
	const { hero, plan } = run;
	if (!isOpen(plan, hero.tx, hero.tz)) return "主人公が歩けないマスにいる";
	if (!inRange(hero.hp, hero.maxHp)) return `主人公のHPが範囲外 (${hero.hp}/${hero.maxHp})`;
	if (!inRange(hero.food, 100)) return `主人公の満腹度が範囲外 (${hero.food})`;
	if (!inRange(hero.light, 100)) return `主人公の灯りが範囲外 (${hero.light})`;
	for (const kind of ITEM_KINDS) {
		const count = hero.bag[kind];
		if (!Number.isInteger(count) || count < 0) return `持ち物 ${kind} の個数が不正 (${count})`;
	}

	const occupied = new Set<number>();
	for (const mob of run.mobs) {
		const { tx, tz } = mob;
		const description = `魔物 ${mob.kind} #${mob.id} (${tx}, ${tz})`;
		if (!isOpen(plan, tx, tz)) return `${description} が歩けないマスにいる`;
		const key = tz * plan.width + tx;
		if (occupied.has(key)) return `${description} が別の魔物と同じマスにいる`;
		occupied.add(key);
		if (hero.hp > 0 && at(hero, tx, tz)) return `${description} が主人公と同じマスにいる`;
		if (!(mob.hp >= 1)) return `${description} のHPが1未満か不正 (${mob.hp})`;
	}
	return null;
}

function deathCause(run: Run): DeathCause | null {
	const damageIndex = run.events.findLastIndex((event) => event.type === "damage" && event.onHero);
	const strike = run.events[damageIndex - 1];
	if (strike?.type === "strike" && typeof strike.by === "number") {
		const mob = run.mobs.find((candidate) => candidate.id === strike.by);
		return mob === undefined ? null : { type: "mob", kind: mob.kind };
	}
	return run.hero.food === 0 ? { type: "hunger" } : null;
}

function anomalyAt(run: Run, type: AnomalyType, reason: string, floor = run.floor): Anomaly {
	const { turn, hero } = run;
	return { type, floor, turn, detail: `${floor}階 ${turn}手目 主人公(${hero.tx}, ${hero.tz})で${reason}` };
}

function exceptionMessage(error: unknown): string {
	return (error instanceof Error ? error.message : String(error)).replaceAll(/\s*[\r\n\u2028\u2029]+\s*/gu, " ");
}

function inspect(run: Run, maxTurns: number, death: DeathCause | null): Anomaly | null {
	const invalid = invalidState(run);
	if (invalid !== null) return anomalyAt(run, "invariant", invalid);
	if (run.outcome === "dead" && death === null) return anomalyAt(run, "invariant", "倒れた原因が分からない");
	if (run.turn > maxTurns) return anomalyAt(run, "tooLong", `上限の${maxTurns}手を超えた`);
	return null;
}

/** すでにある Run を最後まで遊ばせる。 */
export function autoplay(run: Run, options: AutoplayOptions = {}): RunReport {
	const { maxTurns = 20000, stallTurns = 300, potionBelow = 0.4, breadAt = 30, retreat = true } = options;
	const policy = { potionBelow, breadAt, retreat };
	const route: Route = { lastEnemy: null, pursuitTrail: new Set(), leave: null };
	let currentFloor: FloorRecord = { floor: run.floor, turns: run.turn, passed: false };
	const floors = [currentFloor];
	let lightRanOut = run.hero.light === 0;
	let previousProgress = progress(run);
	let lastProgressTurn = run.turn;
	let death = run.outcome === "dead" ? deathCause(run) : null;
	let anomaly = inspect(run, maxTurns, death);

	while (anomaly === null && run.outcome === null) {
		const turnBefore = run.turn;
		try {
			const blocked = takeTurn(run, policy, route);
			if (blocked !== null) anomaly = anomalyAt(run, "noWayOn", blocked);
		} catch (error) {
			anomaly = anomalyAt(run, "exception", `例外が発生した (${exceptionMessage(error)})`, currentFloor.floor);
			break;
		} finally {
			currentFloor.turns += run.turn - turnBefore;
			lightRanOut ||= run.hero.light === 0;
		}

		if (run.floor !== currentFloor.floor) {
			currentFloor.passed = true;
			currentFloor = { floor: run.floor, turns: 0, passed: false };
			floors.push(currentFloor);
			route.lastEnemy = null;
		}
		if (route.leave === "gate") currentFloor.passed = true;
		if (run.outcome === "dead") death = deathCause(run);
		anomaly ??= inspect(run, maxTurns, death);
		if (run.outcome !== null || anomaly !== null) break;

		const nextProgress = progress(run);
		if (nextProgress !== previousProgress) {
			previousProgress = nextProgress;
			lastProgressTurn = run.turn;
		} else if (run.turn - lastProgressTurn >= stallTurns) {
			anomaly = anomalyAt(run, "stalled", `${stallTurns}手のあいだ探索が進まなかった`);
		}
	}

	const outcome = run.outcome !== null && anomaly === null ? run.outcome : "anomaly";
	return {
		seed: run.seed,
		outcome,
		leave: outcome === "escaped" || outcome === "cleared" ? route.leave : null,
		death: outcome === "dead" ? death : null,
		diedInDark: outcome === "dead" && run.hero.light === 0,
		lightRanOut,
		deepestFloor: currentFloor.floor,
		floors,
		turns: run.turn,
		bag: { ...run.hero.bag },
		gold: run.hero.gold,
		hp: run.hero.hp,
		anomaly,
	};
}

/** 種から Run を作って遊ばせる。Run を作るときの例外も異常として返す。 */
export function playRun(seed: number, options?: AutoplayOptions): RunReport {
	let run: Run;
	try {
		run = new Run(seed);
	} catch (error) {
		return {
			seed,
			outcome: "anomaly",
			leave: null,
			death: null,
			diedInDark: false,
			lightRanOut: false,
			deepestFloor: 0,
			floors: [],
			turns: 0,
			bag: { potion: 0, bread: 0, torch: 0, recall: 0 },
			gold: 0,
			hp: 0,
			anomaly: {
				type: "exception",
				floor: 1,
				turn: 0,
				detail: `1階 0手目の探索開始時に例外が発生した (${exceptionMessage(error)})`,
			},
		};
	}
	return autoplay(run, options);
}
