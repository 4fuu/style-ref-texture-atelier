import { hash2 } from '../lib/prng.js';
import { rgbCss } from '../lib/color.js';

// Optical-weight ordered monospace ramp (12 glyphs).
const RAMP = ['.', ':', '-', '=', '+', 'c', 'o', 'x', '0', '#', '8', '@'];
const ANCHORS = [
  [0.0, 0.0],
  [0.1, 0.72],
  [0.3, 2.85],
  [0.5, 5.55],
  [0.7, 8.45],
  [0.88, 10.75],
  [1.0, 11.0],
];
const MONO_STACK =
  'ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", "DejaVu Sans Mono", monospace';

function rampPosition(t) {
  if (t <= 0) return 0;
  for (let i = 1; i < ANCHORS.length; i++) {
    if (t <= ANCHORS[i][0]) {
      const [t0, v0] = ANCHORS[i - 1];
      const [t1, v1] = ANCHORS[i];
      return v0 + ((t - t0) / (t1 - t0)) * (v1 - v0);
    }
  }
  return RAMP.length - 1;
}

// #8 ASCII — bold readable character cells encoding the shared light field,
// with a dedicated falling-off glyph fan in the cast shadow.
export default {
  id: 'ascii',
  defaultColor: '#2f6949',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb } = env;
    const scale = options.scale;
    const density = options.density;
    const seed = (field.seed | 0) ^ 0x8a5c31;
    const cw = 11.6 * scale;
    const ch = 17.6 * scale;
    const fontSize = Math.max(4, 20 * scale).toFixed(2) + 'px';
    const isTile = field.mode === 'tile';
    const maxIdx = RAMP.length - 1;

    // Coarse periodic tone clustering in tile mode keeps runs cohesive (not TV noise).
    const Px = Math.max(2, Math.round(W / (120 * scale)));
    const Py = Math.max(2, Math.round(H / (110 * scale)));

    ctx.save();
    ctx.font = `800 ${fontSize} ${MONO_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = rgbCss(colorRgb);
    ctx.globalAlpha = isTile ? 0.88 + 0.12 * density : 1;

    const cols = Math.ceil(W / cw) + 2;
    const rows = Math.ceil(H / ch) + 2;

    for (let row = -1; row <= rows; row++) {
      for (let col = -1; col <= cols; col++) {
        const gx = (col + 0.5) * cw;
        const gy = (row + 0.5) * ch;
        if (gx < -cw * 0.6 || gx > W + cw * 0.6 || gy < -ch * 0.6 || gy > H + ch * 0.6) continue;

        const h1 = hash2(col + 4096, row + 4096, seed);
        const h2 = hash2(col - 2053, row + 8191, seed ^ 0x51f3);
        let t;
        let keep = 1;

        if (isTile) {
          const n = field.noise.noise2((gx / W) * Px, (gy / H) * Py, [Px, Py], 19);
          t = Math.max(0, Math.min(1, density + (n - 0.5) * 0.09));
          // Low densities leave real spaces between dot/colon clusters.
          keep = Math.min(1, 0.34 + t * 4.4);
        } else {
          const pm = field.pebbleAt(gx, gy);
          if (pm > 0.5) {
            t = field.pebbleToneAt(gx, gy);
            keep = Math.min(1, 0.44 + t * 4.2);
          } else {
            const st = field.shadowToneAt(gx, gy);
            if (st < 0.009) continue;
            // Cast shadow glyphs: + / = near stone falling off to - : . outward.
            t = 0.14 + st * 2.05;
            keep = Math.min(1, 0.36 + st * 6.2);
          }
        }

        if (h2 > keep) continue;

        let idx = Math.round(rampPosition(t) + (h1 - 0.5) * (1.35 - 0.45 * t));
        if (idx < 0) idx = 0;
        if (idx > maxIdx) idx = maxIdx;
        const glyph = RAMP[idx];

        const wx = isTile ? ((gx % W) + W) % W : gx;
        const wy = isTile ? ((gy % H) + H) % H : gy;
        ctx.fillText(glyph, wx, wy);

        if (isTile) {
          // Seamless wrap duplicates for edge-crossing glyph boxes.
          const nearLeft = wx < cw * 0.6;
          const nearRight = wx > W - cw * 0.6;
          const nearTop = wy < ch * 0.6;
          const nearBottom = wy > H - ch * 0.6;
          if (nearLeft) ctx.fillText(glyph, wx + W, wy);
          if (nearRight) ctx.fillText(glyph, wx - W, wy);
          if (nearTop) ctx.fillText(glyph, wx, wy + H);
          if (nearBottom) ctx.fillText(glyph, wx, wy - H);
          if (nearLeft && nearTop) ctx.fillText(glyph, wx + W, wy + H);
          if (nearLeft && nearBottom) ctx.fillText(glyph, wx + W, wy - H);
          if (nearRight && nearTop) ctx.fillText(glyph, wx - W, wy + H);
          if (nearRight && nearBottom) ctx.fillText(glyph, wx - W, wy - H);
        }
      }
    }

    ctx.restore();
  },
};
