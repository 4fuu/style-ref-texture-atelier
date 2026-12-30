import { createOffscreen } from '../lib/field.js';
import { hash2 } from '../lib/prng.js';

// 8x8 Bayer ordered threshold matrix normalized to (0, 1).
const BAYER_8 = [
  0, 32, 8, 40, 2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
];
const THRESH = new Float32Array(64);
for (let i = 0; i < 64; i++) THRESH[i] = (BAYER_8[i] + 0.5) / 64;

let scratch = null;
let scratchCtx = null;
let scratchImg = null;
let scratchBuf = null;

// #7 Dither — strict binary ordered dithering (ink or bare paper, never grey).
// Square pixel blocks from 1–4px following scale; Bayer phase shifts with seed.
export default {
  id: 'dither',
  defaultColor: '#19171b',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb } = env;
    const { mode, density, scale, seed } = options;
    const block = Math.max(1, Math.min(16, Math.round(1.8 * scale))); // ~1–4px crisp blocks

    if (!scratch || scratch.width !== W || scratch.height !== H) {
      scratch = createOffscreen(W, H);
      scratchCtx = scratch.getContext('2d');
      scratchImg = scratchCtx.createImageData(W, H);
      scratchBuf = new Uint32Array(scratchImg.data.buffer);
    }
    const buf32 = scratchBuf;
    buf32.fill(0);

    const r8 = Math.round(colorRgb[0]) & 255;
    const g8 = Math.round(colorRgb[1]) & 255;
    const b8 = Math.round(colorRgb[2]) & 255;
    const inkPx = ((255 << 24) | (b8 << 16) | (g8 << 8) | r8) >>> 0;

    const phaseX = Math.floor(hash2(1, 7, seed) * 8) & 7;
    const phaseY = Math.floor(hash2(3, 11, seed) * 8) & 7;
    const bxCount = Math.ceil(W / block);
    const byCount = Math.ceil(H / block);
    const isTile = mode === 'tile';

    // Pre-sample tone per block first (field lookups outside pixel loop).
    for (let by = 0; by < byCount; by++) {
      const y0 = by * block;
      const y1 = y0 + block < H ? y0 + block : H;
      const thRow = ((by + phaseY) & 7) * 8;

      for (let bx = 0; bx < bxCount; bx++) {
        const x0 = bx * block;
        const x1 = x0 + block < W ? x0 + block : W;
        let tone;
        if (isTile) {
          tone = density;
        } else {
          const cx = x0 + (block >> 1);
          const cy = y0 + (block >> 1);
          tone = field.toneAt(cx, cy); // one lookup: stone tone inside, cast shadow outside
        }
        if (tone <= 0.004) continue;

        const th = THRESH[thRow + ((bx + phaseX) & 7)];
        const nudge = (hash2(bx, by, seed ^ 0x33) - 0.5) * (isTile ? 0.02 : 0.03);
        if (tone <= th + nudge) continue;

        for (let yy = y0; yy < y1; yy++) {
          let idx = yy * W + x0;
          for (let xx = x0; xx < x1; xx++) buf32[idx++] = inkPx;
        }
      }
    }

    scratchCtx.putImageData(scratchImg, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(scratch, 0, 0);
    ctx.restore();
  },
};
