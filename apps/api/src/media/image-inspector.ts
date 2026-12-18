/** Image type + dimensions from the first bytes (magic numbers). The client-declared MIME / extension is never trusted. */
export interface ImageInfo { mime: 'image/jpeg' | 'image/png' | 'image/webp'; ext: 'jpg' | 'png' | 'webp'; width: number; height: number }

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const startsWith = (b: Buffer, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (b: Buffer, from: number, to: number) => b.toString('latin1', from, to);

function jpeg(b: Buffer): ImageInfo | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) { i += 1; continue; }
    // standalone markers without a length
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    const len = b.readUInt16BE(i + 2);
    // SOF0..SOF15 except DHT (c4), JPG (c8), DAC (cc)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = b.readUInt16BE(i + 5);
      const width = b.readUInt16BE(i + 7);
      return width > 0 && height > 0 ? { mime: 'image/jpeg', ext: 'jpg', width, height } : null;
    }
    if (len < 2) return null;
    i += 2 + len;
  }
  return null;
}

function png(b: Buffer): ImageInfo | null {
  if (b.length < 24 || ascii(b, 12, 16) !== 'IHDR') return null;
  const width = b.readUInt32BE(16);
  const height = b.readUInt32BE(20);
  return width > 0 && height > 0 ? { mime: 'image/png', ext: 'png', width, height } : null;
}

function webp(b: Buffer): ImageInfo | null {
  if (b.length < 30) return null;
  const fourcc = ascii(b, 12, 16);
  let width: number, height: number;
  if (fourcc === 'VP8 ') {
    if (!startsWith(b, [0x9d, 0x01, 0x2a], 23)) return null;
    width = b.readUInt16LE(26) & 0x3fff;
    height = b.readUInt16LE(28) & 0x3fff;
  } else if (fourcc === 'VP8L') {
    if (b[20] !== 0x2f) return null;
    const bits = b.readUInt32LE(21);
    width = (bits & 0x3fff) + 1;
    height = ((bits >> 14) & 0x3fff) + 1;
  } else if (fourcc === 'VP8X') {
    width = (b[24] | (b[25] << 8) | (b[26] << 16)) + 1;
    height = (b[27] | (b[28] << 8) | (b[29] << 16)) + 1;
  } else return null;
  return { mime: 'image/webp', ext: 'webp', width, height };
}

/** Returns null when the bytes are not a supported, well-formed jpeg/png/webp (SVG, HEIC, GIF... are rejected). */
export function inspectImage(b: Buffer): ImageInfo | null {
  if (b.length >= 4 && startsWith(b, [0xff, 0xd8, 0xff])) return jpeg(b);
  if (b.length >= 8 && startsWith(b, PNG_SIG)) return png(b);
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return webp(b);
  return null;
}

export const EXT_BY_MIME: Record<ImageInfo['mime'], ImageInfo['ext']> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
/** How many leading bytes are enough to read the type and dimensions of any supported image. */
export const INSPECT_BYTES = 256 * 1024;
