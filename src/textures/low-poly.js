import { mixRgb, rgbCss } from '../lib/color.js';
import { hash2 } from '../lib/prng.js';

// Build jittered-grid triangles (flat topology + hashed diagonal choice, O(N) and deterministic).
// Returns flat coordinate arrays and triangle index triples.
function buildMesh(x0, y0, x1, y1, pitch, seed) {
  const rowH = pitch * 0.9;
  const cols = Math.max(2, Math.ceil((x1 - x0) / pitch)) + 2;
  const rows = Math.max(2, Math.ceil((y1 - y0) / rowH)) + 2;
  const px = new Float32Array(cols * rows);
  const py = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      px[i] = x0 + (c - 1) * pitch + (hash2(c, r, seed + 17) - 0.5) * pitch * 0.68;
      py[i] = y0 + (r - 1) * rowH + (hash2(c, r, seed + 53) - 0.5) * rowH * 0.68;
    }
  }
  const tris = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      if (hash2(c, r, seed + 89) < 0.5) {
        tris.push(a, b, d, b, e, d);
      } else {
        tris.push(a, b, e, a, e, d);
      }
    }
  }
  return { px, py, tris };
}

function makeLowPolyPalette(paperRgb, colorRgb) {
  const cream = mixRgb(paperRgb, colorRgb, 0.18);
  const paleGold = mixRgb(paperRgb, colorRgb, 0.35);
  const lightCitrine = mixRgb(paperRgb, colorRgb, 0.72);
  const bronze = mixRgb(colorRgb, [70, 45, 5], 0.28);
  const darkGold = mixRgb(colorRgb, [48, 30, 4], 0.52);
  const deepBronze = mixRgb(colorRgb, [26, 15, 2], 0.64);
  const stops = [
    [0, cream],
    [0.14, paleGold],
    [0.32, lightCitrine],
    [0.5, colorRgb],
    [0.66, bronze],
    [0.84, darkGold],
    [1, deepBronze],
  ];
  const N = 56;
  const css = [];
  const rgb = [];
  for (let b = 0; b < N; b++) {
    const t = b / (N - 1);
    let s = 0;
    while (s < stops.length - 2 && t > stops[s + 1][0]) s++;
    const [t0, c0] = stops[s];
    const [t1, c1] = stops[s + 1];
    const u = Math.max(0, Math.min(1, (t - t0) / (t1 - t0)));
    const col = mixRgb(c0, c1, u);
    rgb.push(col);
    css.push(rgbCss(col));
  }
  return { css, rgb, N };
}

export default {
  id: 'low-poly',
  defaultColor: '#d59a0a',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb, paperRgb } = env;
    const { mode, density, scale, seed } = options;
    const { css, rgb, N } = makeLowPolyPalette(paperRgb, colorRgb);

    ctx.save();
    ctx.lineJoin = 'round';

    if (mode === 'tile') {
      const pitch = Math.max(9, 42 * scale);
      const { px, py, tris } = buildMesh(-pitch, -pitch, W + pitch, H + pitch, pitch, seed);
      const buckets = css.map(() => new Path2D());
      for (let i = 0; i < tris.length; i += 3) {
        const a = tris[i];
        const b = tris[i + 1];
        const c = tris[i + 2];
        const tId = i / 3;
        // Mean tone driven by density with fixed per-facet spread -> strict monotonic response.
        const t = 0.05 + 0.84 * density + (hash2(tId, 5, seed + 311) - 0.5) * 0.2;
        const bi = Math.max(0, Math.min(N - 1, Math.round(t * (N - 1))));
        const p = buckets[bi];
        p.moveTo(px[a], py[a]);
        p.lineTo(px[b], py[b]);
        p.lineTo(px[c], py[c]);
        p.closePath();
      }
      ctx.lineWidth = 0.75;
      for (let b = 0; b < N; b++) {
        ctx.fillStyle = css[b];
        ctx.strokeStyle = css[b];
        ctx.fill(buckets[b]);
        ctx.stroke(buckets[b]);
      }
      ctx.restore();
      return;
    }

    // ---- Pebble mode: pale faceted cast shadow fan first, then stone facets ----
    const shPitch = Math.max(7, 25 * scale);
    const shMesh = buildMesh(W * 0.18, H * 0.46, W + shPitch, H * 0.88, shPitch, seed + 401);
    const shBuckets = new Map();
    const shT = shMesh.tris;
    const shBase = mixRgb(paperRgb, colorRgb, 0.34);
    const shDeep = mixRgb(paperRgb, colorRgb, 0.46);
    const shShades = [0.0, 0.25, 0.5, 0.75, 1.0].map((u) => rgbCss(mixRgb(shBase, shDeep, u)));
    for (let k = 0; k < 5; k++) shBuckets.set(k, new Path2D());

    for (let i = 0; i < shT.length; i += 3) {
      const a = shT[i];
      const b = shT[i + 1];
      const c = shT[i + 2];
      const cx = (shMesh.px[a] + shMesh.px[b] + shMesh.px[c]) / 3;
      const cy = (shMesh.py[a] + shMesh.py[b] + shMesh.py[c]) / 3;
      if (cx < W * 0.15 || cy < H * 0.48) continue;
      const sh = field.shadowToneAt(cx, cy);
      if (sh <= 0.004) continue;
      const facetId = i / 3;
      const jitter = hash2(facetId, 9, seed + 419);
      // Slightly deeper near stone contact, paler toward fan tip.
      const u = Math.max(0, Math.min(0.999, (1 - sh / 0.28) * 0.7 + jitter * 0.45));
      const p = shBuckets.get((u * 5) | 0);
      p.moveTo(shMesh.px[a], shMesh.py[a]);
      p.lineTo(shMesh.px[b], shMesh.py[b]);
      p.lineTo(shMesh.px[c], shMesh.py[c]);
      p.closePath();
    }
    ctx.save();
    field.shadowPath(ctx);
    ctx.clip();
    ctx.fillStyle = shShades[2];
    ctx.fillRect(0, 0, W, H);
    ctx.lineWidth = 0.7;
    for (let k = 0; k < 5; k++) {
      ctx.fillStyle = shShades[k];
      ctx.strokeStyle = shShades[k];
      ctx.fill(shBuckets.get(k));
      ctx.stroke(shBuckets.get(k));
    }
    ctx.restore();

    // Stone facets: larger in highlight, subdivided smaller in dark core/right cliff.
    const pitch = Math.max(10, 44 * scale);
    const { px, py, tris } = buildMesh(-pitch, -pitch, W + pitch, H + pitch, pitch, seed);
    const buckets = css.map(() => new Path2D());

    const addFacet = (ia, ib, ic, salt) => {
      const ax = px[ia], ay = py[ia];
      const bx = px[ib], by = py[ib];
      const cx = px[ic], cy = py[ic];
      const mx = (ax + bx + cx) / 3;
      const my = (ay + by + cy) / 3;
      if (mx < -20 || mx > W + 20 || my < -20 || my > H + 20) return;
      if (field.pebbleAt(mx, my) < 0.5) return;
      const tc = field.pebbleToneAt(mx, my);
      const jit = (hash2(salt, 77, seed + 503) - 0.5) * 0.13;
      const t = Math.max(0, Math.min(1, tc + jit));
      const bi = Math.max(0, Math.min(N - 1, Math.round(t * (N - 1))));
      const p = buckets[bi];
      p.moveTo(ax, ay);
      p.lineTo(bx, by);
      p.lineTo(cx, cy);
      p.closePath();
    };

    let salt = 1;
    for (let i = 0; i < tris.length; i += 3, salt++) {
      const a = tris[i];
      const b = tris[i + 1];
      const c = tris[i + 2];
      const mx = (px[a] + px[b] + px[c]) / 3;
      const my = (py[a] + py[b] + py[c]) / 3;
      if (mx < -pitch || mx > W + pitch || my < -pitch || my > H + pitch) continue;
      const tm = field.pebbleToneAt(mx, my);
      if (tm > 0.72 && field.pebbleAt(mx, my) > 0.5) {
        // Split dark facets into 4 planar sub-facets for denser cliff/core tessellation.
        const abx = (px[a] + px[b]) * 0.5, aby = (py[a] + py[b]) * 0.5;
        const bcx = (px[b] + px[c]) * 0.5, bcy = (py[b] + py[c]) * 0.5;
        const cax = (px[c] + px[a]) * 0.5, cay = (py[c] + py[a]) * 0.5;
        const ptsX = [px[a], px[b], px[c], abx, bcx, cax];
        const ptsY = [py[a], py[b], py[c], aby, bcy, cay];
        const quads = [[0, 3, 5], [1, 4, 3], [2, 5, 4], [3, 4, 5]];
        for (let q = 0; q < 4; q++) {
          const [i0, i1, i2] = quads[q];
          const x0 = ptsX[i0], y0 = ptsY[i0], x1 = ptsX[i1], y1 = ptsY[i1], x2 = ptsX[i2], y2 = ptsY[i2];
          const tx = (x0 + x1 + x2) / 3;
          const ty = (y0 + y1 + y2) / 3;
          const tMean = field.pebbleToneAt(tx, ty);
          const jit = (hash2(salt, q + 100, seed + 601) - 0.5) * 0.13;
          const t = Math.max(0, Math.min(1, tMean + jit));
          const bi = Math.max(0, Math.min(N - 1, Math.round(t * (N - 1))));
          const path = buckets[bi];
          path.moveTo(x0, y0);
          path.lineTo(x1, y1);
          path.lineTo(x2, y2);
          path.closePath();
        }
      } else {
        addFacet(a, b, c, salt);
      }
    }

    ctx.save();
    field.pebblePath(ctx);
    ctx.clip();
    ctx.fillStyle = css[Math.round(0.35 * (N - 1))];
    ctx.fillRect(0, 0, W, H);
    ctx.lineWidth = 0.75;
    for (let b = 0; b < N; b++) {
      ctx.fillStyle = css[b];
      ctx.strokeStyle = css[b];
      ctx.fill(buckets[b]);
      ctx.stroke(buckets[b]);
    }
    ctx.restore();
    ctx.restore();
  },
};
