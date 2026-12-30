import { rgbCss } from '../lib/color.js';
import { hash2 } from '../lib/prng.js';

function smoothstep(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Append a variable-width closed ribbon strip along sampled points into a Path2D.
// xs, ys, ws hold runLength points; normals computed from neighbor tangents.
function emitRibbon(path, xs, ys, ws, start, end) {
  const n = end - start;
  if (n < 2) return;
  // Forward left side.
  for (let i = 0; i < n; i++) {
    const k = start + i;
    const kp = k > start ? k - 1 : k;
    const kn = k < end - 1 ? k + 1 : k;
    let tx = xs[kn] - xs[kp];
    let ty = ys[kn] - ys[kp];
    const len = Math.hypot(tx, ty) || 1;
    tx /= len; ty /= len;
    const hw = ws[k] * 0.5;
    const lx = xs[k] - ty * hw;
    const ly = ys[k] + tx * hw;
    if (i === 0) path.moveTo(lx, ly);
    else path.lineTo(lx, ly);
  }
  // Backward right side.
  for (let i = n - 1; i >= 0; i--) {
    const k = start + i;
    const kp = k > start ? k - 1 : k;
    const kn = k < end - 1 ? k + 1 : k;
    let tx = xs[kn] - xs[kp];
    let ty = ys[kn] - ys[kp];
    const len = Math.hypot(tx, ty) || 1;
    tx /= len; ty /= len;
    const hw = ws[k] * 0.5;
    path.lineTo(xs[k] + ty * hw, ys[k] - tx * hw);
  }
  path.closePath();
}

// #12 Gravure — burin engraving: smooth parallel streamlines bending around a
// rounded mound whose variable-width filled ribbons swell with local tone and
// thin to hairlines in light. Distinct from crossed hachures and wavy trait lines.
export default {
  id: 'gravure',
  defaultColor: '#99342a',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb } = env;
    const scale = options.scale;
    const density = options.density;
    const isTile = field.mode === 'tile';

    ctx.save();
    ctx.fillStyle = rgbCss(colorRgb);
    ctx.strokeStyle = rgbCss(colorRgb);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.97;

    const maxSamples = Math.ceil((W * 1.25) / Math.max(2, 3.4)) + 8;
    const xs = new Float32Array(maxSamples);
    const ys = new Float32Array(maxSamples);
    const ws = new Float32Array(maxSamples);

    if (isTile) {
      // Gently undulating parallel ribbons with exact vertical & horizontal
      // repeat periods; thickness and secondary lines progress with density.
      const N = Math.max(4, Math.min(120, Math.round(H / (8.2 * scale))));
      const pitch = H / N;
      const phase = (field.seed % 101) * 0.29;
      const A1 = H * 0.016 * Math.min(1.6, 0.7 + 0.3 * scale);
      const A2 = H * 0.009 * Math.min(1.6, 0.7 + 0.3 * scale);
      const A3 = H * 0.004;
      const secAlpha = Math.max(0, Math.min(0.82, (density - 0.3) / 0.28));
      const secPath = new Path2D();
      const mainPath = new Path2D();
      const step = Math.max(3.5, W / 140);

      for (let pass = 0; pass < (secAlpha > 0.01 ? 2 : 1); pass++) {
        const target = pass === 0 ? mainPath : secPath;
        const halfOffset = pass === 0 ? 0 : pitch * 0.5;
        for (let k = -1; k <= N; k++) {
          const y0 = k * pitch + halfOffset;
          const rowPhase = phase + hash2(k + 512, pass, field.seed ^ 0x9911) * 6.283;
          let m = 0;
          for (let x = -step * 2; x <= W + step * 2 + 0.001; x += step) {
            const u = (x / W) * Math.PI * 2;
            const wave = A1 * Math.sin(u * 1 + phase) + A2 * Math.sin(u * 2 + phase * 1.4) + A3 * Math.sin(u * 3 + phase * 0.7);
            // Ribbons swell and thin along their length (burin pressure swell).
            const swell = 0.095 * Math.sin(u * 2 + rowPhase) + 0.05 * Math.sin(u * 3 - rowPhase * 0.6);
            const dLocal = Math.max(0, Math.min(1, density + swell));
            const wf = pass === 0
              ? 0.085 + 0.86 * Math.pow(dLocal, 1.2)
              : 0.24 * secAlpha * (0.4 + 0.6 * dLocal);
            const idx = Math.min(maxSamples - 1, m++);
            xs[idx] = x;
            ys[idx] = y0 + wave;
            ws[idx] = pitch * Math.min(0.95, wf);
          }
          emitRibbon(target, xs, ys, ws, 0, m);
        }
      }

      ctx.fill(mainPath);
      if (secAlpha > 0.01) {
        ctx.globalAlpha = secAlpha;
        ctx.fill(secPath);
      }
      ctx.restore();
      return;
    }

    // ---------------- Pebble mode ----------------
    const pitch = (6.9 - 1.3 * density) * scale;
    const dx = Math.max(3.5, 5.0 * scale);
    const phase = (field.seed % 83) * 0.31;
    const ribbonPath = new Path2D();

    // Smooth stream-function-like flow displacement: lines wrap up and around
    // a rounded mound then sweep down toward the right cliff and base.
    const flowY = (x, y0) => {
      const u = x / W, v = y0 / H;
      const m1 = Math.exp(-0.5 * (Math.pow((u - 0.36) / 0.25, 2) + Math.pow((v - 0.35) / 0.30, 2)));
      const m2 = Math.exp(-0.5 * (Math.pow((u - 0.64) / 0.22, 2) + Math.pow((v - 0.55) / 0.34, 2)));
      const swell = (field.noise.noise2(x / (135 * scale), y0 / (60 * scale), 0, 19) - 0.5) * 9 * scale;
      return -0.105 * H * m1 + 0.042 * H * m2 + 0.055 * (x - W * 0.35) + swell;
    };

    const rowCount = Math.ceil((H * 1.22) / pitch) + 2;
    for (let r = -1; r <= rowCount; r++) {
      const y0 = r * pitch - H * 0.08;
      let runStart = -1;
      let m = 0;

      for (let x = -W * 0.06; x <= W * 1.06; x += dx) {
        if (m >= maxSamples - 1) break;
        const y = y0 + flowY(x, y0);
        const onCanvas = x >= -6 && x <= W + 6 && y >= -10 && y <= H + 10;
        let active = false;
        let w = 0;
        if (onCanvas) {
          const pm = field.pebbleAt(x, y);
          if (pm > 0.04) {
            const t = field.pebbleToneAt(x, y);
            const toneW = smoothstep(0.03, 0.90, t);
            // Hairline in light -> broad burin ribbon in dark core/cliff.
            const wf = 0.115 + 0.85 * Math.pow(toneW, 1.25);
            const pressure = 1 + 0.08 * Math.sin(x / (26 * scale) + r * 1.7 + phase);
            w = pitch * wf * pressure * (0.88 + 0.26 * density);
            active = w > 0.3;
          }
        }

        if (active) {
          xs[m] = x;
          ys[m] = y;
          ws[m] = Math.min(w, pitch * 0.96);
          if (runStart < 0) runStart = m;
          m++;
        } else {
          if (runStart >= 0 && m - runStart >= 2) emitRibbon(ribbonPath, xs, ys, ws, runStart, m);
          runStart = -1;
          m = 0;
        }
      }
      if (runStart >= 0 && m - runStart >= 2) emitRibbon(ribbonPath, xs, ys, ws, runStart, m);
    }

    // Clip engraved ribbons cleanly to stone silhouette.
    ctx.save();
    field.pebblePath(ctx);
    ctx.clip();
    ctx.fill(ribbonPath);
    ctx.restore();

    // Fine engraved cast-shadow streaks: burin lines fanning right from cliff/base
    // whose width follows shadowToneAt, tapering to hairline tips outward.
    const shPitch = Math.max(3.2, 5.6 * scale);
    const shPath = new Path2D();
    const tipX = W * 0.86, tipY = H * 0.68;
    const lineCount = Math.round(38 * Math.pow(scale, -0.15));
    for (let j = 0; j < lineCount; j++) {
      const f = j / (lineCount - 1);
      const outerY = H * (0.575 + 0.275 * f);
      const outerX = W * (0.975 - 0.34 * Math.pow(Math.max(0, f - 0.45) / 0.55, 1.4));
      const rowPh = phase + j * 1.31;
      let runStart = -1;
      let m = 0;
      const xStart = W * 0.56;
      for (let x = xStart; x <= W * 0.99; x += 4 * scale) {
        if (m >= maxSamples - 1) break;
        const tAlong = (x - xStart) / Math.max(1, outerX - xStart);
        // Interpolate from inner convergence toward outer fan edge.
        const innerY = tipY + (outerY - tipY) * 0.35;
        const y = innerY + (outerY - innerY) * tAlong + Math.sin(tAlong * 5 + rowPh) * 1.2 * scale;
        const sh = field.shadowToneAt(x, y);
        const pm = field.pebbleAt(x, y);
        const taper = Math.max(0, Math.min(1, (1.04 - tAlong) * 3.2));
        const w = shPitch * Math.min(0.9, sh * 5.4) * taper;
        if (sh > 0.011 && pm < 0.5 && w > 0.22) {
          xs[m] = x;
          ys[m] = y;
          ws[m] = w;
          if (runStart < 0) runStart = m;
          m++;
        } else {
          if (runStart >= 0 && m - runStart >= 2) emitRibbon(shPath, xs, ys, ws, runStart, m);
          runStart = -1;
          m = 0;
        }
      }
      if (runStart >= 0 && m - runStart >= 2) emitRibbon(shPath, xs, ys, ws, runStart, m);
    }
    ctx.globalAlpha = 0.92;
    ctx.fill(shPath);

    // Subtle burin contour around outline.
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = Math.max(0.8, 1.05 * scale);
    field.pebblePath(ctx);
    ctx.stroke();

    ctx.restore();
  },
};
