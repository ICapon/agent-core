import sharp from 'sharp';
import type { ImageInfo } from './image-inspector';

/** Variants generated for every image (KAN-246). `thumb` is a square crop for grids; `w1080` fits Instagram-style feeds. */
export const VARIANT_SPECS = {
  thumb: { width: 320, height: 320, fit: 'cover' as const },
  w1080: { width: 1080, height: undefined, fit: 'inside' as const },
} as const;
export type VariantName = keyof typeof VARIANT_SPECS;

export interface ProcessedVariant { name: VariantName; buffer: Buffer; width: number; height: number; ext: 'webp'; mime: 'image/webp' }
export interface ProcessedImage {
  /** Same format as the upload, re-encoded without metadata (EXIF/GPS, ICC comments...) and auto-oriented. */
  original: { buffer: Buffer; width: number; height: number };
  variants: ProcessedVariant[];
}

/** Decoding guard against decompression bombs (a tiny file that expands to a huge bitmap). */
const MAX_PIXELS = 40_000_000;

export class UnreadableImageError extends Error {}

function encode(img: sharp.Sharp, mime: ImageInfo['mime']): sharp.Sharp {
  if (mime === 'image/jpeg') return img.jpeg({ quality: 92, mozjpeg: true });
  if (mime === 'image/png') return img.png({ compressionLevel: 9 });
  return img.webp({ quality: 92 });
}

/**
 * Normalizes an uploaded image: applies the EXIF orientation, drops all metadata (sharp strips it unless asked to keep it)
 * and builds the `thumb` and `w1080` WebP variants. Throws `UnreadableImageError` when the bytes are not a decodable image.
 */
export async function processImage(input: Buffer, mime: ImageInfo['mime']): Promise<ProcessedImage> {
  try {
    const base = () => sharp(input, { limitInputPixels: MAX_PIXELS, failOn: 'error' }).rotate();
    const original = await encode(base(), mime).toBuffer({ resolveWithObject: true });
    const variants: ProcessedVariant[] = [];
    for (const [name, spec] of Object.entries(VARIANT_SPECS) as [VariantName, (typeof VARIANT_SPECS)[VariantName]][]) {
      const v = await base().resize({ width: spec.width, height: spec.height, fit: spec.fit, withoutEnlargement: true }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
      variants.push({ name, buffer: v.data, width: v.info.width, height: v.info.height, ext: 'webp', mime: 'image/webp' });
    }
    return { original: { buffer: original.data, width: original.info.width, height: original.info.height }, variants };
  } catch (err) {
    throw new UnreadableImageError(`No se pudo leer la imagen: ${(err as Error).message}`);
  }
}
