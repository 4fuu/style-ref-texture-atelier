import { mixRgb, rgbCss } from '../lib/color.js';
import { hash2, mulberry32 } from '../lib/prng.js';
import { createOffscreen } from '../lib/field.js';

// Convert desired coverage into a threshold on our clumped tooth histogram (monotone & fast).
const THRESH_LUT = (() => {
  const lut = new Float32Array(2049);
  for (let i = 0; i <= 2048; i++) {
    const c = i / 2048;
    // Calibrated smooth curve for ~0.42 clump + 0.33 smooth + 0.25 white mix.
    lut[i] = Math.pow(c, 0.86);
  }
  return lut;
})();

function covToThresh(cov) {
  if (cov <= 0) return -1;
  if (cov >= 1) return 2;
  return THRESH_LUT[(cov * 2048) | 0];
}

function sampleLat(lat, t) {
  const n = lat.length;
  const x = ((t % n) + n) % n;
  const i = x | 0;
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  const a = lat[i];
  const b = lat[(i + 1) % n];
  return a + (b - a) * u;
}

// Tileable 512x512 paper-tooth field (clumped paper peaks + fine grain), baked in pixel units.
function buildToothTile(seed, scale) {
  const S = 512;
  const rng = mulberry32((seed ^ 0x7f4a7c15) >>> 0);
  const period = Math.max(24, Math.min(220, Math.round(S / Math.max(1.6, 3.3 * scale))));
  const lat = new Float32Array(period * period);
  for (let i = 0; i < lat.length; i++) lat[i] = rng();
  const lat2 = new Float32Array(period * period);
  for (let i = 0; i < lat2.length; i++) lat2[i] = rng();

  const out = new Float32Array(S * S);
  const fScale = period / S;
  for (let y = 0; y < S; y++) {
    const fy = y * fScale;
    const iy = fy | 0;
    const ty = fy - iy;
    const iy1 = (iy + 1) % period;
    for (let x = 0; x < S; x++) {
      const fx = x * fScale;
      const ix = fx | 0;
      const tx = fx - ix;
      const ix1 = (ix + 1) % period;
      const i00 = iy * period + ix;
      const i10 = iy * period + ix1;
      const i01 = iy1 * period + ix;
      const i11 = iy1 * period + ix1;
      const a = lat[i00] + (lat[i10] - lat[i00]) * tx;
      const b = lat[i01] + (lat[i11] - lat[i01]) * tx;
      const c0 = lat2[i00] + (lat2[i10] - lat2[i00]) * tx;
      const c1 = lat2[i01] + (lat2[i11] - lat2[i01]) * tx;
      const clump2 = c0 + (c1 - c0) * ty;
      const clump = a + (b - a) * ty;
      // Mottled paper tooth islands + crisp grain.
      out[y * S + x] = 0.44 * clump + 0.31 * clump2 + 0.25 * rng();
    }
  }
  return out;
}

function buildStreakProfiles(seed, scale) {
  const rng = mulberry32((seed ^ 0x29b6d1e3) >>> 0);
  const latB = new Float32Array(256); // broad chalk-swipe lanes
  const latU1 = new Float32Array(256);
  const latU2 = new Float32Array(512);
  const latV1 = new Float32Array(1024);
  for (let i = 0; i < 256; i++) latB[i] = rng();
  for (let i = 0; i < 256; i++) latU1[i] = rng();
  for (let i = 0; i < 512; i++) latU2[i] = rng();
  for (let i = 0; i < 1024; i++) latV1[i] = rng();

  const LEN = 3200;
  const uArr = new Float32Array(LEN);
  const vArr = new Float32Array(LEN);
  const bandArr = new Float32Array(LEN);
  const phaseU = (seed & 255) * 3.1;
  const phaseV = (seed & 127) * 7.7;
  for (let i = 0; i < LEN; i++) {
    uArr[i] =
      (sampleLat(latU1, (i + phaseU) / (120 * scale)) - 0.5) * 0.5 +
      (sampleLat(latU2, (i + phaseU) / (34 * scale)) - 0.5) * 0.3;
    vArr[i] = (sampleLat(latV1, (i + phaseV) / (3.4 * scale)) - 0.5) * 0.55;
    bandArr[i] = sampleLat(latB, (i + phaseV * 0.3) / (16 * scale)) - 0.5; // [-0.5,0.5] swipe lanes
  }
  return { uArr, vArr, bandArr };
}

const chalkFields = new Map();

export default {
  id: 'craie',
  defaultColor: '#2c3e91',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb, paperRgb } = env;
    const { mode, density, scale, seed } = options;

    const angle = 0.45 + (hash2(3, 9, seed) - 0.5) * 0.26;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);

    const key = `${seed}:${scale}`;
    let fields = chalkFields.get(key);
    if (fields) {
      chalkFields.delete(key);
    } else {
      fields = { toothTile: buildToothTile(seed, scale), ...buildStreakProfiles(seed, scale) };
      if (chalkFields.size >= 16) chalkFields.delete(chalkFields.keys().next().value);
    }
    chalkFields.set(key, fields);
    const { toothTile, uArr, vArr, bandArr } = fields;

    const off = createOffscreen(W, H);
    const offCtx = off.getContext('2d');
    const img = offCtx.createImageData(W, H);
    const d = img.data;

    const baseR = colorRgb[0];
    const baseG = colorRgb[1];
    const baseB = colorRgb[2];
    const pale = mixRgb(colorRgb, paperRgb, 0.34);
    const dustyShadow = mixRgb(colorRgb, paperRgb, 0.08);

    if (mode === 'tile') {
      const covBase = 0.05 + 0.88 * density;
      const bandAmp = 0.52 * (1 - 0.6 * density);
      for (let y = 0, idx = 0; y < H; y++) {
        const yOff = y * sa + 1600;
        const yv = y * ca + 1600;
        const tRow = (y & 511) << 9;
        const tOff = (y * 37) & 511;
        for (let x = 0; x < W; x++, idx++) {
          const u = x * ca + yOff;
          const v = -x * sa + yv;
          let ui = u | 0;
          let vi = v | 0;
          if (ui < 0) ui = 0; else if (ui > 3199) ui = 3199;
          if (vi < 0) vi = 0; else if (vi > 3199) vi = 3199;
          // Bold diagonal chalk-rubbed lanes + grainy tooth grooves; coverage tracks density.
          // Break lanes along stroke with uArr envelope + broad 2D clump noise so swipes are organic, not barber stripes.
          const env = 0.55 + 0.9 * uArr[ui];
          const mod = bandArr[vi] * 1.6 * bandAmp * env + (uArr[ui] * 0.6 + vArr[vi] * 0.55) * (0.35 + 0.4 * bandAmp);
          const cov = covBase + mod * (1 - density * 0.45);
          const tw = toothTile[tRow + ((tOff + x) & 511)];
          if (tw < covToThresh(cov)) {
            const tint = 0.88 + 0.24 * tw;
            d[idx * 4] = Math.min(255, baseR * tint) | 0;
            d[idx * 4 + 1] = Math.min(255, baseG * tint) | 0;
            d[idx * 4 + 2] = Math.min(255, baseB * tint) | 0;
            d[idx * 4 + 3] = 248;
          }
        }
      }
      offCtx.putImageData(img, 0, 0);
      ctx.drawImage(off, 0, 0);
      return;
    }

    // Pebble: coarse 14px lattice for smooth shared tone & shadow lookups (fast, smooth fields).
    const step = 14;
    const gw = Math.ceil(W / step) + 2;
    const gh = Math.ceil(H / step) + 2;
    const toneG = new Float32Array(gw * gh); // tone * weight inside stone
    const maskG = new Float32Array(gw * gh);
    const shG = new Float32Array(gw * gh);
    const motG = new Float32Array(gw * gh); // seed-varying low-freq chalk mottling
    for (let gy = 0; gy < gh; gy++) {
      const y = Math.min(H - 1, gy * step);
      for (let gx = 0; gx < gw; gx++) {
        const x = Math.min(W - 1, gx * step);
        const i = gy * gw + gx;
        const w = field.pebbleAt(x, y);
        maskG[i] = w;
        toneG[i] = field.pebbleToneAt(x, y) * w;
        shG[i] = field.shadowToneAt(x, y);
        motG[i] = (field.noise.noise2(x / (75 * scale), y / (62 * scale), 0, 17) - 0.5) * 2;
      }
    }

    const covLUT = new Float32Array(256);
    const bandAmpLUT = new Float32Array(256);
    const lightMixLUT = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const t = i / 255;
      covLUT[i] = 0.03 + 0.9 * Math.pow(t, 0.95);
      bandAmpLUT[i] = 0.38 * Math.pow(1 - t, 1.1) + 0.05;
      lightMixLUT[i] = Math.max(0, Math.min(1, (0.3 - t) / 0.24));
    }

    for (let y = 0, idx = 0; y < H; y++) {
      const fy = y / step;
      const gy = fy | 0;
      const ty = fy - gy;
      const r0 = gy * gw;
      const r1 = r0 + gw;
      const yOff = y * sa + 1600;
      const yv = y * ca + 1600;
      const tRow = (y & 511) << 9;
      const tOff = (y * 37) & 511;
      for (let x = 0; x < W; x++, idx++) {
        const fx = x / step;
        const gx = fx | 0;
        const tx = fx - gx;
        const i00 = r0 + gx;
        const i10 = i00 + 1;
        const i01 = r1 + gx;
        const i11 = i01 + 1;

        const u = x * ca + yOff;
        const v = -x * sa + yv;
        let ui = u | 0;
        let vi = v | 0;
        if (ui < 0) ui = 0; else if (ui > 3199) ui = 3199;
        if (vi < 0) vi = 0; else if (vi > 3199) vi = 3199;
        const band = bandArr[vi] * 2.0;
        const grainSm = uArr[ui] * 0.6 + vArr[vi] * 0.5;

        const wA = maskG[i00] + (maskG[i10] - maskG[i00]) * tx;
        const wB = maskG[i01] + (maskG[i11] - maskG[i01]) * tx;
        const pm = wA + (wB - wA) * ty;

        if (pm > 0.5) {
          const tnA = toneG[i00] + (toneG[i10] - toneG[i00]) * tx;
          const tnB = toneG[i01] + (toneG[i11] - toneG[i01]) * tx;
          const t = (tnA + (tnB - tnA) * ty) / Math.max(0.2, pm);
          const mA = motG[i00] + (motG[i10] - motG[i00]) * tx;
          const mB = motG[i01] + (motG[i11] - motG[i01]) * tx;
          const mot = mA + (mB - mA) * ty;
          const ti = Math.min(255, (t * 255) | 0);
          const ba = bandAmpLUT[ti];
          const env = 0.45 + 1.15 * Math.max(0, uArr[ui] + 0.22);
          const cov = covLUT[ti] + (band * ba * env + grainSm * 0.55 * ba + mot * 0.42 * (1 - t * 0.45));
          const tw = toothTile[tRow + ((tOff + x) & 511)];
          if (tw < covToThresh(cov)) {
            const lm = lightMixLUT[ti];
            const tint = 0.9 + 0.18 * tw;
            const r = (baseR + (pale[0] - baseR) * lm) * tint;
            const g = (baseG + (pale[1] - baseG) * lm) * tint;
            const b = (baseB + (pale[2] - baseB) * lm) * tint;
            d[idx * 4] = Math.min(255, r) | 0;
            d[idx * 4 + 1] = Math.min(255, g) | 0;
            d[idx * 4 + 2] = Math.min(255, b) | 0;
            d[idx * 4 + 3] = 250;
          }
        } else {
          const tw = toothTile[tRow + ((tOff + x) & 511)];
          const sA = shG[i00] + (shG[i10] - shG[i00]) * tx;
          const sB = shG[i01] + (shG[i11] - shG[i01]) * tx;
          const sh = sA + (sB - sA) * ty;
          const sn = sh / 0.24;
          if (sn > 0.03) {
            const cov = sn * 0.68 + (band * 0.3 + grainSm * 0.2) * sn;
            if (tw < covToThresh(cov)) {
              d[idx * 4] = dustyShadow[0] | 0;
              d[idx * 4 + 1] = dustyShadow[1] | 0;
              d[idx * 4 + 2] = dustyShadow[2] | 0;
              d[idx * 4 + 3] = Math.min(255, (165 + 90 * Math.min(1, sn)) | 0);
            }
          }
        }
      }
    }
    offCtx.putImageData(img, 0, 0);
    ctx.drawImage(off, 0, 0);

    const pts = field.pebblePoints;
    if (pts && pts.length > 2) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      field.pebblePath(ctx);
      ctx.strokeStyle = rgbCss(mixRgb(colorRgb, [0, 0, 0], 0.12));
      ctx.lineWidth = Math.max(1.4, 3.4 * Math.min(1.8, scale));
      ctx.globalAlpha = 0.92;
      ctx.stroke();

      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const px = pts[i][0] + (hash2(i, 3, seed) - 0.5) * 3.6 * scale;
        const py = pts[i][1] + (hash2(i, 7, seed) - 0.5) * 3.6 * scale;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.lineWidth = Math.max(1, 4.8 * scale);
      ctx.globalAlpha = 0.34;
      ctx.strokeStyle = rgbCss(colorRgb);
      ctx.stroke();
      ctx.restore();
    }
  },
};

