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
import { advanceCutaway, CLEAR_FRACTION, cutawayHeight, ditherRadius, shouldCutBuilding } from "./shared/cutaway.ts";

const FRONT_CLEARANCE = 0.05;
const MAX_IDLE_SCALE = 1.015;

export function buildingOcclusion(
	material: MeshLambertMaterial,
	bounds: readonly BuildingInfo["bounds"][],
	{ width: bodyWidth, height: bodyHeight }: { width: number; height: number },
	chunkTop: number,
) {
	const body = { value: new Vector4() };
	const projected = new Vector3();
	const side = new Vector3();
	const rowWidth = Math.max(1, Math.min(bounds.length, 1024));
	const rows = Math.max(1, Math.ceil(bounds.length / rowWidth));
	const pixels = new Float32Array(rowWidth * rows);
	const cutHeights = new DataTexture(pixels, rowWidth, rows, RedFormat, FloatType);
	cutHeights.needsUpdate = true;
	const buildings = bounds.map((box) => ({ box, progress: 0 }));
	material.onBeforeCompile = (shader) => {
		shader.uniforms["heroBody"] = body;
		shader.uniforms["cutHeights"] = { value: cutHeights };
		shader.uniforms["cutRowWidth"] = { value: rowWidth };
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
				uniform vec4 heroBody;
				uniform highp sampler2D cutHeights;
				uniform vec3 interiorColor;
				flat varying uint vBuildingId;
				varying float vWorldHeight;
				uniform int cutRowWidth;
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
				int building = int(vBuildingId);
				if (vWorldHeight > texelFetch(cutHeights, ivec2(building % cutRowWidth, building / cutRowWidth), 0).r) discard;
				if (1.0 / gl_FragCoord.w <= heroBody.z - ${FRONT_CLEARANCE}) {
					float distanceToBody = length(gl_FragCoord.xy - heroBody.xy);
					float holes = 1.0 - smoothstep(heroBody.w * ${CLEAR_FRACTION}, heroBody.w, distanceToBody);
					if (bayer4(gl_FragCoord.xy) < holes) discard;
				}`,
			)
			.replace(
				"#include <opaque_fragment>",
				`if (!gl_FrontFacing) outgoingLight = interiorColor;
				#include <opaque_fragment>`,
			);
	};

	const update = (
		camera: PerspectiveCamera,
		focus: Vector3,
		feetY: number,
		width: number,
		height: number,
		seconds: number,
	) => {
		const feet = { x: focus.x, y: feetY, z: focus.z };
		const chestHeight = focus.y - feetY;
		for (const [index, building] of buildings.entries()) {
			const cut = shouldCutBuilding(camera.position, feet, chestHeight, building.box);
			building.progress = advanceCutaway(building.progress, cut, seconds);
			const top = building.box.max[1];
			const limit = cutawayHeight(top, feetY, building.progress);
			// A packed roof vertex can decode just above the original building bounds.
			pixels[index] = limit < top ? limit : chunkTop;
		}
		cutHeights.needsUpdate = true;
		const depth = -projected.copy(focus).applyMatrix4(camera.matrixWorldInverse).z;
		projected.copy(focus).project(camera);
		const centerX = projected.x;
		const centerY = projected.y;
		side.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(bodyWidth / 2);
		let radius = 0;
		let halfWidth = 0;
		for (const y of [feetY, feetY + bodyHeight * MAX_IDLE_SCALE]) {
			for (const sign of [-1, 1]) {
				projected.set(focus.x, y, focus.z).addScaledVector(side, sign).project(camera);
				const xPixels = ((projected.x - centerX) * width) / 2;
				const yPixels = ((projected.y - centerY) * height) / 2;
				radius = Math.max(radius, Math.hypot(xPixels, yPixels));
				halfWidth = Math.max(halfWidth, Math.abs(xPixels));
			}
		}
		body.value.set(
			(centerX * 0.5 + 0.5) * width,
			(centerY * 0.5 + 0.5) * height,
			depth,
			ditherRadius(radius, 2 * halfWidth),
		);
	};
	return {
		update,
		dispose() {
			cutHeights.dispose();
		},
	};
}
