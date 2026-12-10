/** Runs the same checks for seeds starting at 1, or for an explicit set of seeds. */
export function forEachSeed(seeds: number | readonly number[], check: (seed: number) => void): void {
	const values = typeof seeds === "number" ? Array.from({ length: seeds }, (_, index) => index + 1) : seeds;
	for (const seed of values) {
		try {
			check(seed);
		} catch (error) {
			const detail = error instanceof Error ? error.message : String(error);
			throw new Error(`Seed ${seed}: ${detail}`, { cause: error });
		}
	}
}
