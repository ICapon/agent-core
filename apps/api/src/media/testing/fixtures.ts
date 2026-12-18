/** Test images. `jpegBytes`/`webpBytes` are header-only (enough for the inspector); `pngBytes`, `realJpeg` and `jpegWithGps` decode. */
import sharp from 'sharp';
import { crc32, deflateSync } from 'node:zlib';

/** A real, decodable w x h PNG built synchronously (solid colour). */
export function pngBytes(w = 4, h = 3): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 0x7f)]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** A real JPEG with GPS EXIF (to check that normalization strips it). Orientation 6 = rotated 90deg. */
export async function jpegWithGps(w = 60, h = 40, orientation = 1): Promise<Buffer> {
  return sharp({ create: { width: w, height: h, channels: 3, background: '#cc3300' } })
    .withExif({ IFD0: { Make: 'TestCam' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '19/1 25/1 0/1', GPSLongitudeRef: 'W', GPSLongitude: '99/1 8/1 0/1' } })
    .withMetadata({ orientation })
    .jpeg().toBuffer();
}

/** A real, decodable JPEG without metadata. */
export async function realJpeg(w = 60, h = 40): Promise<Buffer> {
  return sharp({ create: { width: w, height: h, channels: 3, background: '#3366cc' } }).jpeg().toBuffer();
}

export function jpegBytes(w = 640, h = 480): Buffer {
  // SOI, APP0 (len 16), SOF0 (len 17), padding
  const b = Buffer.alloc(2 + 18 + 19 + 4);
  let o = 0;
  b.writeUInt16BE(0xffd8, o); o += 2;
  b.writeUInt16BE(0xffe0, o); b.writeUInt16BE(16, o + 2); o += 18;
  b.writeUInt16BE(0xffc0, o); b.writeUInt16BE(17, o + 2); b[o + 4] = 8; b.writeUInt16BE(h, o + 5); b.writeUInt16BE(w, o + 7);
  return b;
}

export function webpBytes(w = 100, h = 50): Buffer {
  const b = Buffer.alloc(30);
  b.write('RIFF', 0, 'latin1');
  b.writeUInt32LE(22, 4);
  b.write('WEBPVP8X', 8, 'latin1');
  b.writeUInt32LE(10, 16);
  b.writeUIntLE(w - 1, 24, 3);
  b.writeUIntLE(h - 1, 27, 3);
  return b;
}

export const SVG_BYTES = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>');
