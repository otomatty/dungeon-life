import { describe, expect, it } from "vite-plus/test";
import { readDataSource } from "../../prototypes/shibuya/src/shared/dataSource.ts";

describe("Shibuya data source", () => {
	it.each(["", "?data=public", "?data=unknown"])("uses public data for %j", (search) => {
		expect(readDataSource(new URLSearchParams(search))).toEqual({ directory: "/chunk-public/", label: "公開用" });
	});

	it("opts into the local data with data=full", () => {
		expect(readDataSource(new URLSearchParams("?data=full"))).toEqual({
			directory: "/chunk/",
			label: "手元専用(実物の外観)",
		});
	});
});
