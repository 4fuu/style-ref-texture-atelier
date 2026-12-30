import { hash2 } from '../lib/prng.js';
import { rgbCss, mixRgb } from '../lib/color.js';

const TAU = Math.PI * 2;

function smoothstep(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function addDot(path, x, y, r) {
  path.moveTo(x + r, y);
  path.arc(x, y, r, 0, TAU);
}

// Weight vectors for 7 palette buckets:
// [0 anchorDeep, 1 anchorMain, 2 anchorSoft, 3 ochre, 4 rose, 5 violet, 6 sky]
const W_HIGHLIGHT = [0.05, 0.10, 0.32, 0.19, 0.14, 0.03, 0.17];
const W_MID = [0.22, 0.31, 0.10, 0.09, 0.10, 0.09, 0.09];
const W_DARK = [0.34, 0.20, 0.02, 0.05, 0.08, 0.25, 0.06];
const W_TILE_LIGHT = [0.01, 0.04, 0.22, 0.26, 0.20, 0.03, 0.24];
const W_TILE_DARK = [0.30, 0.27, 0.03, 0.08, 0.12, 0.17, 0.03];

function mixWeights(out, a, b, t) {
  for (let i = 0; i < 7; i++) out[i] = a[i] + (b[i] - a[i]) * t;
}

function blend3Weights(out, t) {
  const midW = smoothstep(0.16, 0.36, t);
  const darkW = smoothstep(0.54, 0.74, t);
  for (let i = 0; i < 7; i++) {
    const lm = W_HIGHLIGHT[i] + (W_MID[i] - W_HIGHLIGHT[i]) * midW;
    out[i] = lm + (W_DARK[i] - lm) * darkW;
  }
}

function pickBucket(w, r) {
  let sum = 0;
  for (let i = 0; i < 7; i++) sum += w[i];
  let acc = 0;
  const target = r * sum;
  for (let i = 0; i < 7; i++) {
    acc += w[i];
    if (target <= acc) return i;
  }
  return 6;
}

// #13 Pointillisme — thousands of round opal dabs: airy pastel stipple in light,
// multicolor clusters in midtone, dense deep teal/violet/anchor packing in shadow
// and a colorful stipple fan cast shadow. Batched Path2D per palette bucket.
export default {
  id: 'pointillisme',
  defaultColor: '#23868f',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb, paperRgb } = env;
    const scale = options.scale;
    const density = options.density;
    const seed = (field.seed | 0) ^ 0x7c52a1;

    // Three of seven palette buckets are direct derivatives of options.color
    // (deep anchor, pure anchor, pastel anchor) and carry ~half of all dot area.
    const cols = [
      mixRgb(colorRgb, [34, 22, 74], 0.44),
      colorRgb.slice(),
      mixRgb(colorRgb, paperRgb, 0.38),
      mixRgb([233, 181, 63], colorRgb, 0.09),
      mixRgb([232, 112, 148], colorRgb, 0.08),
      mixRgb([111, 65, 156], colorRgb, 0.12),
      mixRgb([126, 199, 214], colorRgb, 0.22),
    ];

    // Two alpha tiers per color: airy pastel dabs and rich saturated dabs.
    const softPaths = cols.map(() => new Path2D());
    const fullPaths = cols.map(() => new Path2D());

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';

    if (field.mode === 'tile') {
      // Coverage & saturation progression: spacing fixed by scale so feature
      // size obeys scale; radius, second-layer fill and darker palette grow with density.
      const targetPitch = 8.6 * scale;
      const nx = Math.max(4, Math.round(W / targetPitch));
      const ny = Math.max(4, Math.round(H / targetPitch));
      const sx = W / nx, sy = H / ny;
      const s = (sx + sy) * 0.5;

      const rBase = s * (0.18 + 0.36 * density);
      const softProb = Math.max(0.08, Math.min(1, 1.15 - 1.5 * density));
      const secProb = Math.max(0, Math.min(1, (density - 0.42) / 0.45));
      const w = new Array(7);
      mixWeights(w, W_TILE_LIGHT, W_TILE_DARK, smoothstep(0.05, 0.92, density));

      for (let iy = 0; iy < ny; iy++) {
        for (let ix = 0; ix < nx; ix++) {
          const h1 = hash2(ix, iy, seed);
          const h2 = hash2(ix, iy, seed ^ 0x51ab);
          const h3 = hash2(ix, iy, seed ^ 0xa37f);
          const h4 = hash2(ix, iy, seed ^ 0x19cd);
          const x = (ix + 0.5 + (h1 - 0.5) * 0.68) * sx;
          const y = (iy + 0.5 + (h2 - 0.5) * 0.68) * sy;
          const r = rBase * (0.86 + 0.28 * h3);
          const bi = pickBucket(w, h4);
          const isSoft = hash2(ix, iy, seed ^ 0x77e1) < softProb;
          const path = isSoft ? softPaths[bi] : fullPaths[bi];

          addDot(path, x, y, r);
          // Seamless wrap duplicates near borders.
          const wrapX = x < r ? W : x > W - r ? -W : 0;
          const wrapY = y < r ? H : y > H - r ? -H : 0;
          if (wrapX) addDot(path, x + wrapX, y, r);
          if (wrapY) addDot(path, x, y + wrapY, r);
          if (wrapX && wrapY) addDot(path, x + wrapX, y + wrapY, r);

          // Secondary staggered dabs pack dark interstices at high density.
          if (secProb > 0 && hash2(ix, iy, seed ^ 0x2d91) < secProb) {
            const ox = x + sx * 0.5, oy = y + sy * 0.5;
            const r2 = s * (0.26 + 0.18 * density) * (0.88 + 0.24 * h2);
            const bi2 = pickBucket(w, h1);
            const p2 = isSoft ? softPaths[bi2] : fullPaths[bi2];
            const cx = ox % W, cy = oy % H;
            addDot(p2, cx, cy, r2);
            const wx = cx < r2 ? W : cx > W - r2 ? -W : 0;
            const wy = cy < r2 ? H : cy > H - r2 ? -H : 0;
            if (wx) addDot(p2, cx + wx, cy, r2);
            if (wy) addDot(p2, cx, cy + wy, r2);
            if (wx && wy) addDot(p2, cx + wx, cy + wy, r2);
          }
        }
      }
    } else {
      // ---------------- Pebble mode ----------------
      const s = 7.4 * scale;
      const w = new Array(7);
      const xMin = W * 0.07, xMax = W * 0.84, yMin = H * 0.10, yMax = H * 0.85;
      const colsN = Math.ceil((xMax - xMin) / s) + 2;
      const rowsN = Math.ceil((yMax - yMin) / s) + 2;

      for (let row = 0; row < rowsN; row++) {
        for (let col = 0; col < colsN; col++) {
          const ix = col + 40, iy = row + 40;
          const h1 = hash2(ix, iy, seed);
          const h2 = hash2(ix, iy, seed ^ 0x33b1);
          const x = xMin + (col + 0.5 + (h1 - 0.5) * 0.9) * s;
          const y = yMin + (row + 0.5 + (h2 - 0.5) * 0.9) * s;
          const pm = field.pebbleAt(x, y);

          if (pm > 0.25) {
            const t = field.pebbleToneAt(x, y);
            const r = s * (0.30 + 0.25 * Math.min(1, t)) * (0.88 + 0.26 * h2);
            blend3Weights(w, t);
            const bi = pickBucket(w, h1 * 0.37 + hash2(ix, iy, seed ^ 0x9117) * 0.63);
            const softP = Math.max(0.06, Math.min(1, 1 - smoothstep(0.13, 0.31, t)));
            const isSoft = hash2(ix, iy, seed ^ 0x55e3) < softP;
            addDot(isSoft ? softPaths[bi] : fullPaths[bi], x, y, r);
          } else {
            // Colorful stipple fan cast shadow, fading softly toward outer penumbra.
            const sh = field.shadowToneAt(x, y);
            if (sh > 0.012 && h2 < Math.min(1, sh * 6.0)) {
              const tPal = 0.10 + sh * 0.85;
              const r = s * (0.21 + sh * 0.95) * (0.88 + 0.24 * h1);
              blend3Weights(w, tPal);
              const bi = pickBucket(w, hash2(ix, iy, seed ^ 0x6c1d));
              const isSoft = hash2(ix, iy, seed ^ 0x28aa) < 0.42;
              addDot(isSoft ? softPaths[bi] : fullPaths[bi], x, y, r);
            }
          }
        }
      }

      // Secondary dark-packing pass (staggered grid) in deep core & right face.
      for (let row = 0; row < rowsN; row++) {
        for (let col = 0; col < colsN; col++) {
          const ix = col + 80, iy = row + 80;
          const x = xMin + (col + 1.0 + (hash2(ix, iy, seed ^ 0x11) - 0.5) * 0.85) * s;
          const y = yMin + (row + 1.0 + (hash2(ix, iy, seed ^ 0x22) - 0.5) * 0.85) * s;
          if (field.pebbleAt(x, y) < 0.5) continue;
          const t = field.pebbleToneAt(x, y);
          if (t < 0.53) continue;
          const p2 = Math.min(0.94, (t - 0.53) / 0.26);
          const h = hash2(ix, iy, seed ^ 0x99aa);
          if (h > p2) continue;
          blend3Weights(w, Math.max(0.6, t));
          const bi = pickBucket(w, hash2(ix, iy, seed ^ 0x4411));
          const r = s * (0.31 + 0.15 * t) * (0.88 + 0.24 * hash2(ix, iy, seed ^ 0x7722));
          addDot(fullPaths[bi], x, y, r);
        }
      }
    }

    // Paint pastel tier first, then saturated tier on top for clean overlaps.
    ctx.globalAlpha = 0.64;
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = rgbCss(cols[i]);
      ctx.fill(softPaths[i]);
    }
    ctx.globalAlpha = 0.95;
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = rgbCss(cols[i]);
      ctx.fill(fullPaths[i]);
    }
    ctx.restore();
  },
};
