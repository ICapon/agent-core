import { inspectImage } from './image-inspector';
import { jpegBytes, pngBytes, SVG_BYTES, webpBytes } from './testing/fixtures';

describe('inspectImage', () => {
  it('detects png, jpeg and webp with their dimensions', () => {
    expect(inspectImage(pngBytes(4, 3))).toEqual({ mime: 'image/png', ext: 'png', width: 4, height: 3 });
    expect(inspectImage(jpegBytes(640, 480))).toEqual({ mime: 'image/jpeg', ext: 'jpg', width: 640, height: 480 });
    expect(inspectImage(webpBytes(100, 50))).toEqual({ mime: 'image/webp', ext: 'webp', width: 100, height: 50 });
  });

  it('rejects svg, text, gif and truncated files', () => {
    expect(inspectImage(SVG_BYTES)).toBeNull();
    expect(inspectImage(Buffer.from('hello world, not an image'))).toBeNull();
    expect(inspectImage(Buffer.from('GIF89a......................'))).toBeNull();
    expect(inspectImage(Buffer.from([0xff, 0xd8, 0xff]))).toBeNull();
    expect(inspectImage(Buffer.alloc(0))).toBeNull();
  });
});
