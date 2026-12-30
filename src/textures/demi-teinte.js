import { rgbCss } from '../lib/color.js';
import { hash2 } from '../lib/prng.js';

// #4 Demi-teinte — classic circular halftone screen. Dot area tracks local tone,
// so dots stay tiny in the upper-left highlight and merge dark in core/right face.
function addCircle(path, cx, cy, r) {
  path.moveTo(cx + r, cy);
  path.arc(cx, cy, r, 0, Math.PI * 2);
}

export default {
  id: 'demi-teinte',
  defaultColor: '#d54330',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb } = env;
    const { mode, density, scale, seed } = options;

    ctx.save();
    ctx.fillStyle = rgbCss(colorRgb);
    ctx.globalAlpha = 1;

    if (mode === 'tile') {
      // Seamless square lattice: integer counts of cells across W and H.
      const targetPitch = 12.5 * scale;
      const Nx = Math.max(2, Math.round(W / targetPitch));
      const Ny = Math.max(2, Math.round(H / targetPitch));
      const dx = W / Nx;
      const dy = H / Ny;
      const rBase = Math.sqrt(density / Math.PI);
      const path = new Path2D();

      for (let iy = -1; iy <= Ny; iy++) {
        for (let ix = -1; ix <= Nx; ix++) {
          const wx = ((ix % Nx) + Nx) % Nx;
          const wy = ((iy % Ny) + Ny) % Ny;
          const cx = (ix + 0.5) * dx;
          const cy = (iy + 0.5) * dy;
          // Slight press jitter so seed matters; dots grow until they merge at 90%.
          const jit = 0.95 + 0.10 * hash2(wx, wy, seed ^ 0x4d31);
          const r = Math.min(dx, dy) * Math.min(0.68, rBase) * jit;
          if (r < 0.3) continue;
          // Only draw non-wrapped range + neighbours that can touch the canvas.
          if (cx + r < 0 || cx - r > W || cy + r < 0 || cy - r > H) continue;
          addCircle(path, cx, cy, r);
        }
      }
      ctx.fill(path);
      ctx.restore();
      return;
    }

    // ---- Pebble mode: dot radius from local field tone (stone + cast shadow fan) ----
    const targetPitch = 10.2 * scale * Math.sqrt(W / 640);
    const spacing = Math.max(3.5, targetPitch);
    const cols = Math.ceil(W / spacing) + 2;
    const rows = Math.ceil(H / spacing) + 2;
    const ox = (W - (cols - 2) * spacing) * 0.5;
    const oy = (H - (rows - 2) * spacing) * 0.5;
    const path = new Path2D();

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const gx = ox + col * spacing;
        const gy = oy + row * spacing;
        if (gx < -spacing || gx > W + spacing || gy < -spacing || gy > H + spacing) continue;

        let t = field.toneAt(gx, gy);
        const inside = field.pebbleAt(gx, gy);
        if (inside < 0.5) {
          // Cast shadow fan: amplify shadowToneAt into a visible dot fan (~0.16..0.38).
          const sh = field.shadowToneAt(gx, gy);
          if (sh < 0.006) continue;
          t = Math.min(0.44, sh * 1.4) * Math.min(1, inside + 0.9);
        } else if (t < 0.012) {
          continue;
        }

        // Area proportional to effective tone, capped just past touching so cores merge.
        const rMax = t > 0.72 ? 0.64 : 0.60;
        const r = spacing * Math.min(rMax, Math.sqrt(Math.pow(t, 0.92) / Math.PI))
          * (0.95 + 0.1 * hash2(col, row, seed ^ 0x77));
        if (r < 0.32) continue;
        addCircle(path, gx, gy, r);
      }
    }

    ctx.fill(path);
    ctx.restore();
  },
};
