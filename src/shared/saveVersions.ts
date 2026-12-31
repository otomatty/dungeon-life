// Brings saves of earlier versions up to date, one version at a time.
//
// To change the form of a save: raise SAVE_VERSION, change the form in save.ts, and add a step here
// that turns a save of the last version into one of the new. Never change a step once it is out: it
// describes how saves looked back then. That is why no step uses the names and lists of the game.
// A step need not look at what it is given: what comes out at the end is checked (see save.ts).

export const SAVE_VERSION = 4;

type Raw = Readonly<Record<string, unknown>>;

/** Version 2 brought the dungeon. */
const addDungeon = (save: Raw): Raw => ({ ...save, version: 2, gold: 0, bestFloor: 0, clears: 0 });

/** Version 3: the hero can clear the wasteland. */
const addClearing = (save: Raw): Raw => ({
	...save,
	version: 3,
	land: [],
	materials: { grass: 0, stone: 0, wood: 0 },
});

/** Version 4: every game has a valley of its own, a calendar, and room for a village that grows. */
function addVillage({ timeOfDay, bestFloor, clears, land, materials, ...save }: Raw): Raw {
	return {
		...save,
		version: 4,
		// Until then there was only this one valley.
		seed: 20261230,
		time: { day: 0, minute: timeOfDay === "day" ? 480 : timeOfDay === "night" ? 1200 : null },
		items: materials,
		gear: [],
		land: { ground: land, crops: [], growth: [], soil: [] },
		village: {
			stage: 1,
			districts: ["westHill", "lowerStreet"],
			buildings: [],
			residents: [],
			plans: [],
			trades: [],
			encyclopedia: [],
		},
		dungeons: { mossyRuins: { bestFloor, clears } },
		expedition: null,
	};
}

/** By the version of the save it takes, the step that turns it into the next. */
const STEPS: ReadonlyMap<unknown, (save: Raw) => Raw> = new Map([
	[1, addDungeon],
	[2, addClearing],
	[3, addVillage],
]);

/** The save as the present version has it, still unchecked. Null when nobody knows its version. */
export function broughtUpToDate(save: Raw): Raw | null {
	if (save["version"] === SAVE_VERSION) return save;
	const step = STEPS.get(save["version"]);
	return step === undefined ? null : broughtUpToDate(step(save));
}
