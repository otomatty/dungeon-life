import { SAVE_VERSION, type SaveData } from "../../shared/save.ts";
import { MINUTE_OF } from "./clock.ts";
import { PLAYER_START } from "./map.ts";

// How every new game begins. This module has no rendering dependencies, so it can be unit-tested.

/** `seed`: decides where trees and rocks stand in the valley. */
export function newGame(seed: number): SaveData {
	return {
		version: SAVE_VERSION,
		seed,
		time: { day: 0, minute: MINUTE_OF.day },
		playTimeSec: 0,
		player: { ...PLAYER_START, facing: "down" },
		gold: 0,
		items: {},
		gear: [],
		land: { ground: [], crops: [], growth: [], soil: [] },
		village: {
			stage: 1,
			districts: ["westHill", "lowerStreet"],
			buildings: [],
			residents: [],
			plans: [],
			trades: [],
			encyclopedia: [],
		},
		dungeons: {},
		expedition: null,
	};
}
