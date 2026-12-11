import {
	Color,
	DataTexture,
	FloatType,
	RedFormat,
	Vector3,
	Vector4,
	type MeshLambertMaterial,
	type PerspectiveCamera,
} from "three";
import type { BuildingInfo } from "./shared/chunkFormat.ts";
import { advanceCutaway, cutawayHeight, shouldCutBuilding } from "./shared/cutaway.ts";

export function buildingOcclusion(material: MeshLambertMaterial, bounds: readonly BuildingInfo["bounds"][]) {
	const chest = { value: new Vector4() };
	const projected = new Vector3();
	const heights = Float32Array.from(bounds, ({ max }) => max[1]);
	const cutHeights = new DataTexture(heights, heights.length, 1, RedFormat, FloatType);
	cutHeights.needsUpdate = true;
	const buildings = bounds.map((box) => ({ box, progress: 0 }));
	material.onBeforeCompile = (shader) => {
		shader.uniforms["heroChest"] = chest;
		shader.uniforms["cutHeights"] = { value: cutHeights };
		shader.uniforms["interiorColor"] = { value: new Color(0x1b1e24) };
		shader.vertexShader = shader.vertexShader
			.replace(
				"#include <common>",
				`#include <common>
				attribute uint buildingId;
				flat varying uint vBuildingId;
				varying float vWorldHeight;`,
			)
			.replace(
				"#include <project_vertex>",
				`#include <project_vertex>
				vBuildingId = buildingId;
				vWorldHeight = (modelMatrix * vec4(transformed, 1.0)).y;`,
			);
		shader.fragmentShader = shader.fragmentShader
			.replace(
				"#include <common>",
				`#include <common>
				uniform vec4 heroChest;
				uniform highp sampler2D cutHeights;
				uniform vec3 interiorColor;
				flat varying uint vBuildingId;
				varying float vWorldHeight;
				float bayer2(vec2 cell) {
					return mod(dot(mod(cell, 2.0), vec2(2.0, 3.0)), 4.0);
				}
				float bayer4(vec2 pixel) {
					vec2 cell = floor(pixel);
					return (4.0 * bayer2(cell) + bayer2(floor(cell / 2.0)) + 0.5) / 16.0;
				}`,
			)
			.replace(
				"#include <clipping_planes_fragment>",
				`#include <clipping_planes_fragment>
				if (vWorldHeight > texelFetch(cutHeights, ivec2(int(vBuildingId), 0), 0).r) discard;
				if (1.0 / gl_FragCoord.w <= heroChest.z - 0.5) {
					float distanceToChest = length(gl_FragCoord.xy - heroChest.xy);
					float holes = 1.0 - smoothstep(heroChest.w * 0.25, heroChest.w, distanceToChest);
					if (bayer4(gl_FragCoord.xy) < holes) discard;
				}`,
			)
			.replace(
				"#include <opaque_fragment>",
				`if (!gl_FrontFacing) outgoingLight = interiorColor;
				#include <opaque_fragment>`,
			);
	};

	return (camera: PerspectiveCamera, focus: Vector3, feetY: number, width: number, height: number, seconds: number) => {
		const feet = { x: focus.x, y: feetY, z: focus.z };
		const chestHeight = focus.y - feetY;
		for (const [index, building] of buildings.entries()) {
			const cut = shouldCutBuilding(camera.position, feet, chestHeight, building.box);
			building.progress = advanceCutaway(building.progress, cut, seconds);
			heights[index] = cutawayHeight(building.box.max[1], feetY, building.progress);
		}
		cutHeights.needsUpdate = true;
		const depth = -projected.copy(focus).applyMatrix4(camera.matrixWorldInverse).z;
		projected.copy(focus).project(camera);
		chest.value.set((projected.x * 0.5 + 0.5) * width, (projected.y * 0.5 + 0.5) * height, depth, height * 0.17);
	};
}
