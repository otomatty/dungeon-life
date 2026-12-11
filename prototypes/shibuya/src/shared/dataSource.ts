export function readDataSource(query: URLSearchParams) {
	return query.get("data") === "full"
		? ({ directory: "/chunk/", label: "手元専用(実物の外観)" } as const)
		: ({ directory: "/chunk-public/", label: "公開用" } as const);
}

export type ChunkDirectory = ReturnType<typeof readDataSource>["directory"];
