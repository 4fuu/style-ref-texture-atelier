import { mixRgb, rgbCss } from '../lib/color.js';
import { hash2 } from '../lib/prng.js';

// #6 Pixel — chunky 8-bit square grid, 4 discrete paper/ink tones, stair-stepped
// silhouette and blocky cast shadow. Level 0 leaves core paper exposed.
export default {
  id: 'pixel',
  defaultColor: '#2e77bd',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb, paperRgb } = env;
    const { mode, density, scale, seed } = options;

    // Four discrete tones derived from paper + ink.
    const palette = [
      null, // level 0: bare paper
      rgbCss(mixRgb(paperRgb, colorRgb, 0.25)),
      rgbCss(mixRgb(paperRgb, colorRgb, 0.58)),
      rgbCss(colorRgb),
    ];

    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    if (mode === 'tile') {
      // Pixel-block pattern whose average level increases with density.
      const cell = Math.max(2, Math.round(14 * scale));
      const Nx = Math.max(2, Math.round(W / cell));
      const Ny = Math.max(2, Math.round(H / cell));
      const levels = [[], [], [], []];
      const nxL = 5; // low-frequency patch lattice (periodic -> seamless)
      const nyL = 4;

      for (let gy = 0; gy < Ny; gy++) {
        for (let gx = 0; gx < Nx; gx++) {
          const lx = (gx / Nx) * nxL;
          const ly = (gy / Ny) * nyL;
          const x0 = Math.floor(lx), y0 = Math.floor(ly);
          const fx = lx - x0, fy = ly - y0;
          const sx = fx * fx * (3 - 2 * fx);
          const sy = fy * fy * (3 - 2 * fy);
          const h00 = hash2(x0 % nxL, y0 % nyL, seed ^ 0x91);
          const h10 = hash2((x0 + 1) % nxL, y0 % nyL, seed ^ 0x91);
          const h01 = hash2(x0 % nxL, (y0 + 1) % nyL, seed ^ 0x91);
          const h11 = hash2((x0 + 1) % nxL, (y0 + 1) % nyL, seed ^ 0x91);
          const nSmooth = h00 + (h10 - h00) * sx + (h01 - h00) * sy + (h00 - h10 - h01 + h11) * sx * sy;
          const nFine = hash2(gx, gy, seed ^ 0x37);
          const n = nSmooth * 0.62 + nFine * 0.38; // [0,1] mean ~0.5
          // Monotonic shift of tone with density -> non-decreasing level per cell.
          const t = n * 0.78 + density * 1.05 - 0.13;
          const lvl = t < 0.30 ? 0 : t < 0.60 ? 1 : t < 0.92 ? 2 : 3;
          levels[lvl].push(gx, gy);
        }
      }

      for (let lvl = 1; lvl < 4; lvl++) {
        const arr = levels[lvl];
        if (!arr.length) continue;
        ctx.fillStyle = palette[lvl];
        for (let i = 0; i < arr.length; i += 2) {
          const gx = arr[i], gy = arr[i + 1];
          const px0 = Math.round((gx * W) / Nx);
          const px1 = Math.round(((gx + 1) * W) / Nx);
          const py0 = Math.round((gy * H) / Ny);
          const py1 = Math.round(((gy + 1) * H) / Ny);
          ctx.fillRect(px0, py0, px1 - px0, py1 - py0);
        }
      }
      ctx.restore();
      return;
    }

    // ---- Pebble mode: quantize stone tone and cast shadow per chunky cell ----
    const cs = Math.max(3, Math.round(14 * scale));
    const cols = Math.ceil(W / cs);
    const rows = Math.ceil(H / cs);
    const levels = [[], [], [], []];

    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const cx = gx * cs + cs * 0.5;
        const cy = gy * cs + cs * 0.5;
        if (cx > W || cy > H) continue;
        const h = hash2(gx, gy, seed ^ 0x5b);
        const pm = field.pebbleAt(cx, cy);
        let lvl = 0;
        if (pm >= 0.5) {
          const t = field.pebbleToneAt(cx, cy) + (h - 0.5) * 0.07;
          lvl = t < 0.046 ? 0 : t < 0.20 ? 1 : t < 0.63 ? 2 : 3;
        } else {
          const sh = field.shadowToneAt(cx, cy);
          if (sh < 0.016) continue;
          // Pale blocky shadow fan: mostly tone 1 with a few tone 2 blocks near stone.
          lvl = h < 0.14 + sh * 0.75 ? 2 : 1;
        }
        levels[lvl].push(gx * cs, gy * cs);
      }
    }

    for (let lvl = 1; lvl < 4; lvl++) {
      const arr = levels[lvl];
      if (!arr.length) continue;
      ctx.fillStyle = palette[lvl];
      for (let i = 0; i < arr.length; i += 2) {
        ctx.fillRect(arr[i], arr[i + 1], cs, cs);
      }
    }

    ctx.restore();
  },
};
