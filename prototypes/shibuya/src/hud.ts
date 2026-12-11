import type { WebGLRenderer } from "three";
import type { Point } from "./shared/orbit.ts";

export function createHud(element: HTMLElement) {
	const frames: { at: number; ms: number }[] = [];
	let previous: number | undefined;
	const { dataset } = document.body;
	return (at: number, renderer: WebGLRenderer, quality: string, { x, z }: Point) => {
		if (previous !== undefined) frames.push({ at, ms: at - previous });
		previous = at;
		while ((frames[0]?.at ?? Infinity) < at - 1000) frames.shift();
		let sum = 0;
		let worst = 0;
		for (const { ms } of frames) {
			sum += ms;
			worst = Math.max(worst, ms);
		}
		const average = frames.length === 0 ? 0 : sum / frames.length;
		const fps = average > 0 ? 1000 / average : 0;
		const { calls, triangles } = renderer.info.render;
		const { textures } = renderer.info.memory;
		const { width, height } = renderer.domElement;
		dataset["fps"] = fps.toFixed(1);
		dataset["frameMs"] = average.toFixed(2);
		dataset["drawCalls"] = String(calls);
		dataset["triangles"] = String(triangles);
		dataset["playerX"] = x.toFixed(4);
		dataset["playerZ"] = z.toFixed(4);

		element.textContent = [
			`${fps.toFixed(1)} FPS · ${average.toFixed(1)} ms 平均 / ${worst.toFixed(1)} ms 最悪`,
			`描画 ${calls} 回 / ${triangles.toLocaleString("ja-JP")} 三角形 / テクスチャ ${textures}`,
			`画質 ${quality} · ${width} × ${height}`,
			`位置 x ${x.toFixed(2)} / z ${z.toFixed(2)}`,
		].join("\n");
	};
}
