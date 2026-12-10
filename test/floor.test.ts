import { describe, expect, it } from "vite-plus/test";
import { DUNGEON, MOBS } from "../src/client/game/dungeon/content.ts";
import { generateFloor, isOpen, type FloorPlan, type Pos } from "../src/client/game/dungeon/floor.ts";
import { forEachSeed } from "./seeds.ts";

const key = (plan: FloorPlan, pos: Pos): number => pos.tz * plan.width + pos.tx;

/** Every floor tile that can be walked to from the entrance. */
function reachable(plan: FloorPlan): Set<number> {
	const visited = new Set<number>();
	if (!isOpen(plan, plan.start.tx, plan.start.tz)) return visited;

	const queue = [plan.start];
	visited.add(key(plan, plan.start));
	for (const pos of queue) {
		for (const [dx, dz] of [
			[1, 0],
			[-1, 0],
			[0, 1],
			[0, -1],
		] as const) {
			const next = { tx: pos.tx + dx, tz: pos.tz + dz };
			if (!isOpen(plan, next.tx, next.tz) || visited.has(key(plan, next))) continue;
			visited.add(key(plan, next));
			queue.push(next);
		}
	}
	return visited;
}

function kindsOn(floor: number) {
	const kinds = new Set<string>();
	forEachSeed(6, (seed) => {
		for (const { kind } of generateFloor(seed, floor).monsters) kinds.add(kind);
	});
	return kinds;
}

describe("dungeon floors", () => {
	it("builds the same floor from the same seed", () => {
		expect(generateFloor(42, 3)).toEqual(generateFloor(42, 3));
		expect(generateFloor(42, 3).open).not.toEqual(generateFloor(43, 3).open);
	});

	it("keeps every floor connected, clear at the entrance and reproducible across seeds", () => {
		forEachSeed(100, (seed) => {
			for (let floor = 1; floor <= DUNGEON.floors; floor++) {
				const plan = generateFloor(seed, floor);
				const reach = reachable(plan);
				const detail = `Floor ${floor}`;
				expect(reach.size, detail).toBe(plan.open.filter(Boolean).length);
				const destinations = [plan.stairs, ...plan.monsters, ...plan.chests, ...plan.rooms];
				expect(
					destinations.filter((pos) => !reach.has(key(plan, pos))),
					detail,
				).toEqual([]);
				const occupied = [plan.stairs, ...plan.monsters, ...plan.chests, ...plan.torches];
				expect(
					occupied.some((pos) => key(plan, pos) === key(plan, plan.start)),
					detail,
				).toBe(false);
				const bosses = plan.monsters.filter(({ kind }) => MOBS[kind].boss);
				expect(bosses, detail).toHaveLength(floor % 5 === 0 ? 1 : 0);
				expect(plan.boss, detail).toBe(floor % 5 === 0);
				expect(JSON.stringify(plan), detail).toBe(JSON.stringify(generateFloor(seed, floor)));
			}
		});
	});

	it("keeps a wall around the edge and puts torches on solid wall", () => {
		const plan = generateFloor(7, 2);
		for (let tx = 0; tx < plan.width; tx++) {
			expect(isOpen(plan, tx, 0)).toBe(false);
			expect(isOpen(plan, tx, plan.depth - 1)).toBe(false);
		}
		for (const torch of plan.torches) {
			expect(isOpen(plan, torch.tx, torch.tz)).toBe(false);
			expect(isOpen(plan, torch.tx, torch.tz + 1)).toBe(true);
		}
	});

	it("reports every coordinate outside a floor as closed", () => {
		const plan = generateFloor(7, 2);
		expect(isOpen(plan, -1, plan.start.tz)).toBe(false);
		expect(isOpen(plan, plan.width, plan.start.tz)).toBe(false);
		expect(isOpen(plan, plan.start.tx, -1)).toBe(false);
		expect(isOpen(plan, plan.start.tx, plan.depth)).toBe(false);
	});

	it("puts a boss on every fifth floor", () => {
		const fifth = generateFloor(3, 5);
		expect(fifth.boss).toBe(true);
		expect(fifth.monsters.some((monster) => monster.kind === "kingSlime")).toBe(true);
		const tenth = generateFloor(3, 10);
		expect(tenth.boss).toBe(true);
		expect(tenth.monsters.some((monster) => monster.kind === "skeletonKing")).toBe(true);
		expect(tenth.monsters.filter((monster) => monster.kind === "skeleton")).toHaveLength(3);
	});

	it("changes its monsters with the depth", () => {
		expect([...kindsOn(1)].toSorted()).toEqual(["bat", "slime"]);
		expect(kindsOn(8).has("slime")).toBe(false);
		expect(kindsOn(8).has("orc") || kindsOn(8).has("ghost")).toBe(true);
	});
});
