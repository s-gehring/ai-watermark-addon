import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { detectVideoMark, soraLogoScore } from '../../src/background/video-marks';

async function load(name: string, crop?: { left: number; top: number; width: number; height: number }) {
  const image = sharp(new URL(`./fixtures/${name}`, import.meta.url).pathname).removeAlpha();
  const { data, info } = await (crop ? image.extract(crop) : image).raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, channels: 3 as const, data };
}

describe('detectVideoMark', () => {
  it('finds the Sora logo wherever it is in the frame', async () => {
    expect(detectVideoMark(await load('visible-watermark/sora.jpg'))).toBe('sora-visible');
    expect(detectVideoMark(await load('visible-watermark/sora.jpg', { left: 10, top: 350, width: 390, height: 300 }))).toBe('sora-visible');
  });

  it('finds the marks of the image check too', async () => {
    expect(detectVideoMark(await load('visible-watermark/gemini-v1.jpg'))).toBe('gemini-visible');
  });

  it('ignores frames without a mark', async () => {
    expect(detectVideoMark(await load('visible-watermark/sora.jpg', { left: 0, top: 0, width: 400, height: 400 }))).toBeNull();
    expect(detectVideoMark(await load('visible-watermark/clean.jpg'))).toBeNull();
  });

  it('skips frames too small to carry the logo', () => {
    expect(soraLogoScore({ width: 40, height: 40, channels: 3, data: new Uint8Array(40 * 40 * 3) })).toBe(-1);
  });
});
