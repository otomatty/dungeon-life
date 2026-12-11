export const QUALITY = {
	low: { label: "低", scale: 0.5, shadows: false, effects: false },
	mid: { label: "中", scale: 0.75, shadows: false, effects: false },
	high: { label: "高", scale: 1, shadows: true, effects: true },
};

export type Quality = keyof typeof QUALITY;

export function readQuality(query: URLSearchParams): Quality {
	const value = query.get("q");
	return value === "low" || value === "high" ? value : "mid";
}
