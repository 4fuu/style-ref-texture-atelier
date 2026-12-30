import { hash2 } from '../lib/prng.js';
import { rgbCss } from '../lib/color.js';
import { bakeNoiseGrid } from '../lib/noise.js';

// Four pen families at distinct angles: progressive cross-hatching as tone rises.
const FAMILIES = [
  { angle: -0.58, spacing: 10.4, threshold: 0.082, salt: 11 },
  { angle: 0.69, spacing: 11.0, threshold: 0.235, salt: 23 },
  { angle: -1.18, spacing: 10.0, threshold: 0.44, salt: 37 },
  { angle: 0.12, spacing: 9.3, threshold: 0.63, salt: 53 },
];

// #11 Hachures — hand-bowed variable-pressure pen cross-hatching with broken
// runs driven continuously by local tone (no rectangular zone gates), diagonal
// cast-shadow hatch fan and a double pen contour.
export default {
  id: 'hachures',
  defaultColor: '#34404e',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb } = env;
    const scale = options.scale;
    const density = options.density;
    const isTile = field.mode === 'tile';
    const seed = field.seed | 0;
    const lwScale = 0.85 + 0.35 * density;

    ctx.save();
    ctx.strokeStyle = rgbCss(colorRgb);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([]);

    const cx = W * 0.5, cy = H * 0.5;
    const R = Math.hypot(W, H) * 0.5 + 24;
    const maxSteps = Math.ceil((2 * R) / (3.2 * scale)) + 8;
    const onArr = new Uint8Array(maxSteps + 4);
    const toneArr = new Float32Array(maxSteps + 4);
    const pxArr = new Float32Array(maxSteps + 4);
    const pyArr = new Float32Array(maxSteps + 4);

    const drawFamilies = () => {
      for (let fi = 0; fi < FAMILIES.length; fi++) {
        const fam = FAMILIES[fi];
        const spacing = fam.spacing * scale;
        const step = Math.max(2.4, 4.6 * scale);
        const ca = Math.cos(fam.angle);
        const sa = Math.sin(fam.angle);
        const nx = -sa, ny = ca;

        // Smooth per-family noise breaks runs organically without straight gates.
        const breakGrid = bakeNoiseGrid(W, H, 6, (x, y) =>
          field.noise.noise2(x / (30 * scale), y / (30 * scale), 0, fam.salt + 200)
        );

        const buckets = [
          { path: new Path2D(), lw: 0.85 * lwScale, alpha: 0.56 },
          { path: new Path2D(), lw: 1.2 * lwScale, alpha: 0.72 },
          { path: new Path2D(), lw: 1.62 * lwScale, alpha: 0.86 },
          { path: new Path2D(), lw: 2.12 * lwScale, alpha: 0.94 },
          { path: new Path2D(), lw: 2.75 * lwScale, alpha: 1.0 },
        ];
        const lwRatio = 10.4 / fam.spacing;

        const phase = hash2(fi, 7, seed ^ fam.salt) * spacing;
        const mMin = Math.floor((-R - phase) / spacing);
        const mMax = Math.ceil((R - phase) / spacing);

        for (let m = mMin; m <= mMax; m++) {
          const bow = (hash2(m, fi, seed ^ 0x99a7) - 0.5) * 11 * scale;
          const tilt = (hash2(m, fi + 19, seed ^ 0x31c5) - 0.5) * 0.038;
          const wobPhase = hash2(m, fi + 41, seed ^ 0x7712) * 6.28;

          let n = 0;
          const sMin = Math.floor(-R / step);
          const sMax = Math.ceil(R / step);

          for (let sIdx = sMin; sIdx <= sMax; sIdx++) {
            const along = sIdx * step;
            const u = along / R;
            const perp =
              m * spacing + phase +
              bow * (u * u - 0.25) +
              tilt * along +
              1.35 * scale * Math.sin(along / (37 * scale) + wobPhase);
            const x = cx + nx * perp + ca * along;
            const y = cy + ny * perp + sa * along;
            const onCanvas = x >= -24 && x <= W + 24 && y >= -24 && y <= H + 24;

            let t = 0;
            let thr = fam.threshold;
            if (onCanvas) {
              t = field.toneAt(x, y);
              const nb = breakGrid(x, y) - 0.5;
              thr += nb * (fi === 0 ? 0.13 : 0.095);
              if (isTile) {
                const wave =
                  0.5 +
                  0.27 * Math.sin(Math.PI * 2 * (3 * x / W + 2 * y / H) + seed * 0.13) +
                  0.15 * Math.sin(Math.PI * 2 * (x / W - 3 * y / H) - seed * 0.07);
                t = Math.max(0, Math.min(1, density + (wave - 0.5) * 0.15 + nb * 0.06));
              }
            }

            // Continuous threshold with smooth run-end feathering and stochastic
            // pen lifts only in the narrow transition margin (organic broken runs).
            const over = t - thr;
            let on = onCanvas && over > 0;
            if (on && over < 0.05) {
              const frag = hash2(m * 131 + sIdx, fi * 17, seed ^ 0x63ac);
              if (frag > 0.35 + over * 13) on = false;
            }

            const idx = n++;
            onArr[idx] = on ? 1 : 0;
            toneArr[idx] = t;
            pxArr[idx] = x;
            pyArr[idx] = y;
          }

          for (let i = 1; i < n - 1; i++) {
            if (!onArr[i] && onArr[i - 1] && onArr[i + 1]) onArr[i] = 1;
          }
          for (let i = 1; i < n - 1; i++) {
            if (onArr[i] && !onArr[i - 1] && !onArr[i + 1] && toneArr[i] < fam.threshold + 0.14) {
              onArr[i] = 0;
            }
          }

          let runBi = -1;
          for (let i = 0; i < n; i++) {
            if (!onArr[i]) {
              runBi = -1;
              continue;
            }
            const avgT = i > 0 && onArr[i - 1] ? 0.5 * (toneArr[i - 1] + toneArr[i]) : toneArr[i];
            const rel = (avgT - fam.threshold) / 0.2;
            let bi = 0;
            if (rel >= 0.85) bi = 4;
            else if (rel >= 0.62) bi = 3;
            else if (rel >= 0.40) bi = 2;
            else if (rel >= 0.18) bi = 1;

            const p = buckets[bi].path;
            const x = pxArr[i], y = pyArr[i];
            if (i > 0 && onArr[i - 1]) {
              if (bi === runBi) {
                p.lineTo(x, y);
              } else {
                p.moveTo(pxArr[i - 1], pyArr[i - 1]);
                p.lineTo(x, y);
              }
            } else {
              p.moveTo(x, y);
              p.lineTo(x + ca * 0.12, y + sa * 0.12);
            }
            runBi = bi;
          }
        }

        for (let b = 0; b < buckets.length; b++) {
          ctx.globalAlpha = buckets[b].alpha;
          ctx.lineWidth = buckets[b].lw * lwRatio * Math.min(scale, 1.8);
          ctx.stroke(buckets[b].path);
        }
      }
    };

    if (isTile) {
      drawFamilies();
      ctx.restore();
      return;
    }

    // ---------------- Pebble mode ----------------
    // 1) Cast-shadow diagonal pen fan outside stone: clean parallel diagonal pen
    // strokes (sloping up-right) with feathered ends governed by shadowToneAt.
    const ang = -0.52;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const nx = -sa, ny = ca;
    const fanSpace = 8.8 * scale;
    const fcx = W * 0.76, fcy = H * 0.68;
    const fR = Math.hypot(W, H) * 0.32;
    const shLines = [
      { path: new Path2D(), lw: 1.2 * scale },
      { path: new Path2D(), lw: 1.75 * scale },
    ];
    const mCount = Math.ceil((2 * fR) / fanSpace) + 4;
    const fSteps = Math.ceil((2 * fR) / (4.5 * scale)) + 4;
    const fxs = new Float32Array(fSteps + 2), fys = new Float32Array(fSteps + 2), fOn = new Uint8Array(fSteps + 2);
    for (let m = -mCount / 2; m < mCount / 2; m++) {
      const perp0 = m * fanSpace + (hash2(m | 0, 5, seed ^ 0x8f31) - 0.5) * fanSpace * 0.28;
      const thr = 0.011 + hash2(m | 0, 11, seed ^ 0x3b91) * 0.02;
      const bow = (hash2(m | 0, 21, seed ^ 0x66a1) - 0.5) * 5 * scale;
      let n = 0;
      for (let s = 0; s < fSteps; s++) {
        const along = -fR + s * 4.5 * scale;
        const u = along / fR;
        const x = fcx + nx * (perp0 + bow * (u * u - 0.3)) + ca * along;
        const y = fcy + ny * (perp0 + bow * (u * u - 0.3)) + sa * along;
        fxs[n] = x; fys[n] = y;
        const sh = field.shadowToneAt(x, y);
        fOn[n] = sh > thr && field.pebbleAt(x, y) < 0.5 ? 1 : 0;
        n++;
      }
      for (let i = 1; i < n - 1; i++) {
        if (!fOn[i] && fOn[i - 1] && fOn[i + 1]) fOn[i] = 1;
      }
      let openBi = -1;
      for (let i = 0; i < n; i++) {
        const x = fxs[i], y = fys[i];
        if (fOn[i]) {
          const sh = field.shadowToneAt(x, y);
          const bi = sh > 0.12 ? 1 : 0;
          const p = shLines[bi].path;
          if (i > 0 && fOn[i - 1] && openBi === bi) p.lineTo(x, y);
          else if (i > 0 && fOn[i - 1]) { p.moveTo(fxs[i - 1], fys[i - 1]); p.lineTo(x, y); }
          else { p.moveTo(x, y); p.lineTo(x + ca * 0.2, y + sa * 0.2); }
          openBi = bi;
        } else {
          openBi = -1;
        }
      }
    }
    ctx.globalAlpha = 0.9;
    for (const b of shLines) {
      ctx.lineWidth = b.lw;
      ctx.stroke(b.path);
    }

    // 2) Stone cross-hatching clipped to shared silhouette.
    ctx.save();
    field.pebblePath(ctx);
    ctx.clip();
    drawFamilies();
    ctx.restore();

    // 3) Signature double pen contour.
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 2.15 * scale;
    field.pebblePath(ctx);
    ctx.stroke();
    ctx.save();
    ctx.translate(3.0 * scale, -2.5 * scale);
    ctx.globalAlpha = 0.62;
    ctx.lineWidth = 1.1 * scale;
    field.pebblePath(ctx);
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  },
};
