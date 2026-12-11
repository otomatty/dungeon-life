import { Vector3, Vector4, type MeshLambertMaterial, type PerspectiveCamera } from "three";

export function buildingOcclusion(material: MeshLambertMaterial) {
	const chest = { value: new Vector4() };
	const projected = new Vector3();
	material.onBeforeCompile = (shader) => {
		shader.uniforms["heroChest"] = chest;
		shader.fragmentShader = shader.fragmentShader
			.replace(
				"#include <common>",
				`#include <common>
				uniform vec4 heroChest;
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
				if (1.0 / gl_FragCoord.w <= heroChest.z - 0.5) {
					float distanceToChest = length(gl_FragCoord.xy - heroChest.xy);
					float holes = 1.0 - smoothstep(heroChest.w * 0.25, heroChest.w, distanceToChest);
					if (bayer4(gl_FragCoord.xy) < holes) discard;
				}`,
			);
	};

	return (camera: PerspectiveCamera, position: Vector3, width: number, height: number) => {
		const depth = -projected.copy(position).applyMatrix4(camera.matrixWorldInverse).z;
		projected.copy(position).project(camera);
		chest.value.set((projected.x * 0.5 + 0.5) * width, (projected.y * 0.5 + 0.5) * height, depth, height * 0.17);
	};
}
