import { LinearMipmapLinearFilter, NearestFilter, RepeatWrapping, SRGBColorSpace, Texture } from "three";

// Pixel art must be magnified with nearest-neighbour filtering, which keeps
// every pixel crisp however close the camera gets.

/** Texture for a tile that repeats across large surfaces (mipmapped to avoid shimmer far away). */
export function tileTexture(image: HTMLImageElement | HTMLCanvasElement): Texture {
	const texture = new Texture(image);
	texture.colorSpace = SRGBColorSpace;
	texture.magFilter = NearestFilter;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.wrapS = RepeatWrapping;
	texture.wrapT = RepeatWrapping;
	texture.needsUpdate = true;
	return texture;
}

/** Texture for a sprite or sprite sheet (no mipmaps, so frames never bleed into each other). */
export function spriteTexture(image: HTMLImageElement): Texture {
	const texture = new Texture(image);
	texture.colorSpace = SRGBColorSpace;
	texture.magFilter = NearestFilter;
	texture.minFilter = NearestFilter;
	texture.generateMipmaps = false;
	texture.needsUpdate = true;
	return texture;
}

/** Smoothly filtered texture, for the few images that should not look pixelated (light rays). */
export function softTexture(image: HTMLImageElement): Texture {
	const texture = new Texture(image);
	texture.colorSpace = SRGBColorSpace;
	texture.needsUpdate = true;
	return texture;
}

/** Copy of a tile texture that repeats u x v times across a surface. */
export function repeated(texture: Texture, u: number, v: number): Texture {
	const copy = texture.clone();
	copy.repeat.set(u, v);
	copy.needsUpdate = true;
	return copy;
}
