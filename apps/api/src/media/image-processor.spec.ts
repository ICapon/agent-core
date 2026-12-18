import sharp from 'sharp';
import { processImage, UnreadableImageError } from './image-processor';
import { jpegWithGps, pngBytes, realJpeg } from './testing/fixtures';

const solid = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: '#223344' } });

describe('processImage', () => {
  it('strips EXIF/GPS from the original and keeps it a jpeg', async () => {
    const input = await jpegWithGps(60, 40);
    expect((await sharp(input).metadata()).exif).toBeDefined(); // the fixture does carry EXIF
    const out = await processImage(input, 'image/jpeg');
    const meta = await sharp(out.original.buffer).metadata();
    expect(meta.format).toBe('jpeg');
    expect(meta.exif).toBeUndefined();
    expect(out.original.buffer.includes(Buffer.from('TestCam'))).toBe(false);
  });

  it('applies the EXIF orientation before dropping it (portrait stays portrait)', async () => {
    const out = await processImage(await jpegWithGps(60, 40, 6), 'image/jpeg');
    expect([out.original.width, out.original.height]).toEqual([40, 60]);
  });

  it('builds thumb (320 square crop) and w1080 (max width 1080) as webp for a large image', async () => {
    const big = await solid(2000, 1000).png().toBuffer();
    const out = await processImage(big, 'image/png');
    const by = Object.fromEntries(out.variants.map((v) => [v.name, v]));
    expect([by.thumb.width, by.thumb.height]).toEqual([320, 320]);
    expect([by.w1080.width, by.w1080.height]).toEqual([1080, 540]);
    for (const v of out.variants) expect((await sharp(v.buffer).metadata()).format).toBe('webp');
    expect([out.original.width, out.original.height]).toEqual([2000, 1000]);
  });

  it('never enlarges small images', async () => {
    const out = await processImage(pngBytes(50, 30), 'image/png');
    for (const v of out.variants) expect(v.width).toBeLessThanOrEqual(50);
    expect(out.variants.find((v) => v.name === 'w1080')).toMatchObject({ width: 50, height: 30 });
  });

  it('handles webp and rejects bytes that only look like an image', async () => {
    const webp = await solid(80, 60).webp().toBuffer();
    expect((await processImage(webp, 'image/webp')).original.width).toBe(80);
    await expect(processImage(Buffer.concat([(await realJpeg()).subarray(0, 200), Buffer.alloc(50, 1)]), 'image/jpeg')).rejects.toBeInstanceOf(UnreadableImageError);
    await expect(processImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]), 'image/png')).rejects.toBeInstanceOf(UnreadableImageError);
  });
});
