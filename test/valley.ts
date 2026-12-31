import { blockedTiles, plantValley, type Valley } from "../src/client/game/map.ts";

/** The valley the tests take a close look at. Which plant grows on which tile is known here, so they can name tiles. */
export const VALLEY_SEED = 20261230;
export const VALLEY: Valley = plantValley(VALLEY_SEED);
/** Where nobody can walk in it before any land is cleared. */
export const BLOCKED = blockedTiles(VALLEY);
