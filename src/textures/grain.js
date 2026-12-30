import { createOffscreen } from '../lib/field.js';

// Cached scratch layer (deterministic: fully cleared and rewritten every render).
let scratch = null;
let scratchCtx = null;
let scratchImg = null;
let scratchBuf = null;

// #5 Grain — stochastic sand-like pigment particles on a transparent layer
// composited over paper, so paper tooth shows through every speckle gap.
export default {
  id: 'grain',
  defaultColor: '#c2841f',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb } = env;
    const { mode, density, scale, seed } = options;
    const isTile = mode === 'tile';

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

    // Inline xorshift32 PRNG seeded per render (deterministic, zero allocation).
    let state = ((seed | 0) ^ 0x9e3779b9) >>> 0 || 0x1234567;
    const nextU32 = () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return state >>> 0;
    };

    // Local desired coverage F -> Poisson thinning acceptance p = -ln(1-F)/K.
    const K = 2.6;
    const gs = 8; // power-of-two coarse coverage grid for fast lookups
    const gw = (W >> 3) + 2;
    const gh = (H >> 3) + 2;
    const covGrid = new Float32Array(gw * gh);
    const invK = 1 / K;

    for (let gy = 0; gy < gh; gy++) {
      const y = Math.min(H - 1, gy * gs);
      const rowOff = gy * gw;
      for (let gx = 0; gx < gw; gx++) {
        const x = Math.min(W - 1, gx * gs);
        let F;
        if (isTile) {
          F = Math.min(0.92, density);
        } else {
          const pm = field.pebbleAt(x, y);
          if (pm >= 0.5) {
            const t = field.pebbleToneAt(x, y);
            F = (t - 0.035) * 1.12;
            const m = field.noise.noise2(x / (26 * scale), y / (26 * scale), 0, 33) - 0.5;
            F += m * 0.14;
          } else {
            const sh = field.shadowToneAt(x, y);
            if (sh < 0.008 && pm < 0.2) {
              covGrid[rowOff + gx] = 0;
              continue;
            }
            F = Math.min(0.56, sh * 1.3) + (field.noise.noise2(x / (20 * scale), y / (20 * scale), 0, 71) - 0.5) * 0.06;
            F *= Math.min(1, pm + 0.9);
          }
          F = Math.max(0, Math.min(0.92, F));
        }
        covGrid[rowOff + gx] = -Math.log(1 - F) * invK;
      }
    }

    // Particle footprint ~ (2.0*scale)^2 pixels; calibrate mean area empirically (256 samples).
    const sc = Math.max(0.35, Math.min(3.2, scale));
    const baseW = 2.0 * sc;
    const baseH = 2.0 * sc;
    let areaSum = 0;
    for (let k = 0; k < 256; k++) {
      const s1 = nextU32();
      const pw = Math.max(1, ((baseW * (0.72 + 0.62 * ((s1 & 1023) / 1024))) | 0) + 1);
      const ph = Math.max(1, ((baseH * (0.72 + 0.62 * (((s1 >>> 11) & 1023)) / 1024)) | 0) + 1);
      const skip = (pw * ph >= 4) && ((s1 >>> 24) & 3) !== 3 ? 1 : 0;
      areaSum += pw * ph - skip;
    }
    const avgArea = Math.max(0.5, areaSum / 256);
    const nTry = Math.ceil((K * W * H) / avgArea);
    const lastRowW = W - 1;
    const lastRowH = H - 1;
    const maxGX = gw - 2;
    const maxGY = gh - 2;

    for (let i = 0; i < nTry; i++) {
      const u = nextU32();
      const x0 = u % W;
      const y0 = nextU32() % H;
      // Inline bilinear lookup of acceptance probability on the 8px grid.
      const gx = x0 >> 3;
      const gy = y0 >> 3;
      const fx = (x0 & 7) * 0.125;
      const fy = (y0 & 7) * 0.125;
      const gxc = gx < maxGX ? gx : maxGX;
      const gyc = gy < maxGY ? gy : maxGY;
      const i00 = gyc * gw + gxc;
      const pA = covGrid[i00], pB = covGrid[i00 + 1];
      const pC = covGrid[i00 + gw], pD = covGrid[i00 + gw + 1];
      const p = (pA + (pB - pA) * fx) * (1 - fy) + (pC + (pD - pC) * fx) * fy;
      if (p <= 0) continue;
      const ur = nextU32() / 4294967296;
      if (ur >= p) continue;

      const s1 = nextU32();
      const pw = Math.max(1, ((baseW * (0.72 + 0.62 * ((s1 & 1023) / 1024))) | 0) + 1);
      const ph = Math.max(1, ((baseH * (0.72 + 0.62 * (((s1 >>> 11) & 1023)) / 1024)) | 0) + 1);
      const skipCorner = (pw * ph >= 4) && ((s1 >>> 24) & 3) !== 3 ? (s1 >>> 26) & 3 : -1;

      if (isTile) {
        for (let dy = 0; dy < ph; dy++) {
          const yy = y0 + dy <= lastRowH ? y0 + dy : (y0 + dy) % H;
          let xs = 0;
          let xe = pw;
          if (dy === 0) {
            if (skipCorner === 0) xs = 1;
            else if (skipCorner === 1) xe = pw - 1;
          } else if (dy === ph - 1) {
            if (skipCorner === 2) xs = 1;
            else if (skipCorner === 3) xe = pw - 1;
          }
          const rowOff = yy * W;
          if (x0 + xe <= W) {
            const rowStart = rowOff + x0;
            for (let dx = xs; dx < xe; dx++) buf32[rowStart + dx] = inkPx;
          } else {
            for (let dx = xs; dx < xe; dx++) buf32[rowOff + ((x0 + dx) <= lastRowW ? (x0 + dx) : (x0 + dx) % W)] = inkPx;
          }
        }
      } else if (x0 + pw <= W && y0 + ph <= H) {
        for (let dy = 0; dy < ph; dy++) {
          let xs = 0;
          let xe = pw;
          if (dy === 0) {
            if (skipCorner === 0) xs = 1;
            else if (skipCorner === 1) xe = pw - 1;
          } else if (dy === ph - 1) {
            if (skipCorner === 2) xs = 1;
            else if (skipCorner === 3) xe = pw - 1;
          }
          const rowStart = (y0 + dy) * W + x0;
          for (let dx = xs; dx < xe; dx++) buf32[rowStart + dx] = inkPx;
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
