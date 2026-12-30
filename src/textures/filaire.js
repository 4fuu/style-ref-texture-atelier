import { rgbCss } from '../lib/color.js';
import { hash2, mulberry32 } from '../lib/prng.js';

// Bowyer–Watson Delaunay triangulation on a modest deterministic point set.
function delaunay(pts) {
  const n = pts.length;
  if (n < 3) return [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const dx = maxX - minX || 1;
  const dy = maxY - minY || 1;
  const dmax = Math.max(dx, dy);
  const mx = (minX + maxX) * 0.5;
  const my = (minY + maxY) * 0.5;
  const all = pts.slice();
  all.push([mx - 20 * dmax, my - dmax], [mx, my + 20 * dmax], [mx + 20 * dmax, my - dmax]);

  const circum = (a, b, c) => {
    const ax = all[a][0], ay = all[a][1];
    const bx = all[b][0], by = all[b][1];
    const cx = all[c][0], cy = all[c][1];
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-9) return { a, b, c, x: 0, y: 0, r2: -1 };
    const a2 = ax * ax + ay * ay;
    const b2 = bx * bx + by * by;
    const c2 = cx * cx + cy * cy;
    const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
    const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
    const r2 = (ax - ux) * (ax - ux) + (ay - uy) * (ay - uy);
    return { a, b, c, x: ux, y: uy, r2 };
  };

  let tris = [circum(n, n + 1, n + 2)];
  for (let i = 0; i < n; i++) {
    const px = all[i][0], py = all[i][1];
    const keep = [];
    const edgeMap = new Map();
    for (let t = 0; t < tris.length; t++) {
      const tr = tris[t];
      const ddx = px - tr.x;
      const ddy = py - tr.y;
      if (ddx * ddx + ddy * ddy <= tr.r2) {
        const es = [[tr.a, tr.b], [tr.b, tr.c], [tr.c, tr.a]];
        for (const [u, v] of es) {
          const key = u < v ? `${u}_${v}` : `${v}_${u}`;
          if (edgeMap.has(key)) edgeMap.delete(key);
          else edgeMap.set(key, [u, v]);
        }
      } else {
        keep.push(tr);
      }
    }
    for (const [u, v] of edgeMap.values()) keep.push(circum(u, v, i));
    tris = keep;
  }
  return tris
    .filter((t) => t.a < n && t.b < n && t.c < n && t.r2 > 0)
    .map((t) => [t.a, t.b, t.c]);
}

function dotOnPath(path, x, y, r) {
  path.moveTo(x + r, y);
  path.arc(x, y, r, 0, Math.PI * 2);
}

export default {
  id: 'filaire',
  defaultColor: '#167d5a',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb } = env;
    const { mode, density, scale, seed } = options;
    const ink = rgbCss(colorRgb);

    ctx.save();
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (mode === 'tile') {
      // Isotropic jittered square lattice (dx == dy in px even on wide thin swatch bands)
      // split cleanly into triangles; period Nx*dx == W wraps seamlessly in x.
      const target = 28 * scale;
      const Nx = Math.max(4, Math.round(W / target));
      const dx = W / Nx;
      const dy = dx;
      const rows = Math.ceil(H / dy) + 2;
      const pt = (ix, iy) => {
        const wx = ((ix % Nx) + Nx) % Nx;
        return [
          ix * dx + (hash2(wx, iy, seed ^ 0x31) - 0.5) * dx * 0.72,
          iy * dy + (hash2(wx, iy, seed ^ 0x73) - 0.5) * dy * 0.72,
        ];
      };

      const path = new Path2D();
      for (let iy = -2; iy <= rows; iy++) {
        for (let ix = -2; ix <= Nx + 2; ix++) {
          const p00 = pt(ix, iy);
          const p10 = pt(ix + 1, iy);
          const p01 = pt(ix, iy + 1);
          const p11 = pt(ix + 1, iy + 1);
          path.moveTo(p00[0], p00[1]); path.lineTo(p10[0], p10[1]);
          path.moveTo(p00[0], p00[1]); path.lineTo(p01[0], p01[1]);
          // Exactly one non-crossing diagonal per quad.
          const wx = ((ix % Nx) + Nx) % Nx;
          if (hash2(wx, iy, seed ^ 0x9d) < 0.5) {
            path.moveTo(p00[0], p00[1]); path.lineTo(p11[0], p11[1]);
          } else {
            path.moveTo(p10[0], p10[1]); path.lineTo(p01[0], p01[1]);
          }
        }
      }

      ctx.globalAlpha = 0.62 + 0.38 * density;
      ctx.lineWidth = (0.75 + 2.1 * density) * Math.max(0.5, scale);
      ctx.stroke(path);

      // Node dots at vertices (grow with density).
      ctx.globalAlpha = 0.6 + 0.4 * density;
      ctx.beginPath();
      const nodeR = (0.8 + 1.1 * density) * Math.max(0.5, scale);
      for (let iy = -1; iy <= rows; iy++) {
        for (let ix = 0; ix < Nx; ix++) {
          if (hash2(ix, iy, seed ^ 0x2b) > 0.42) continue;
          const p = pt(ix, iy);
          if (p[0] < -nodeR || p[0] > W + nodeR || p[1] < -nodeR || p[1] > H + nodeR) continue;
          dotOnPath(ctx, p[0], p[1], nodeR);
          if (p[0] < nodeR) dotOnPath(ctx, p[0] + W, p[1], nodeR);
          if (p[0] > W - nodeR) dotOnPath(ctx, p[0] - W, p[1], nodeR);
        }
      }
      ctx.fill();
      ctx.restore();
      return;
    }

    // ---- Pebble mode: 3D wireframe mesh + node dots + fan wireframe shadow ----
    const uScale = (W / 640) * scale;
    // Clean fan-shaped wireframe cast shadow: fan polygon outline + triangulated fan ribs.
    field.shadowPath(ctx);
    ctx.globalAlpha = 0.66;
    ctx.lineWidth = Math.max(0.75, 1.35 * uScale);
    ctx.stroke();

    const fanMesh = new Path2D();
    const tip = [0.942 * W, 0.618 * H];
    const seg = (a, b) => { fanMesh.moveTo(a[0], a[1]); fanMesh.lineTo(b[0], b[1]); };
    // Fan ribs converging toward tip through fan body.
    seg([0.24 * W, 0.775 * H], [0.775 * W, 0.775 * H]);
    seg([0.50 * W, 0.765 * H], tip);
    seg([0.76 * W, 0.735 * H], tip);
    seg([0.805 * W, 0.545 * H], tip);
    seg([0.65 * W, 0.80 * H], tip);
    seg([0.805 * W, 0.545 * H], [0.862 * W, 0.558 * H]);
    seg([0.862 * W, 0.558 * H], [0.908 * W, 0.668 * H]);
    seg([0.775 * W, 0.70 * H], [0.885 * W, 0.64 * H]);
    seg([0.72 * W, 0.64 * H], [0.91 * W, 0.615 * H]);
    ctx.globalAlpha = 0.46;
    ctx.lineWidth = Math.max(0.6, 1.05 * uScale);
    ctx.stroke(fanMesh);

    // Mesh points: boundary vertices on exact contour + jittered interior lattice.
    const pts = [];
    const boundaryFlags = [];
    const contour = field.pebblePoints;
    const stepC = Math.max(2, Math.round(2.5 / Math.max(0.5, scale)));
    for (let i = 0; i < contour.length; i += stepC) {
      pts.push(contour[i].slice());
      boundaryFlags.push(true);
    }
    const spacing = 33 * scale * (W / 640);
    const cols = Math.ceil(W / spacing);
    const rows = Math.ceil(H / spacing);
    const rng = mulberry32((seed ^ 0x7f4a) >>> 0);
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const x = (c + (r & 1 ? 0.5 : 0) + (rng() - 0.5) * 0.6) * spacing;
        const y = (r + (rng() - 0.5) * 0.6) * spacing;
        if (field.pebbleAt(x, y) > 0.92) {
          pts.push([x, y]);
          boundaryFlags.push(false);
        }
      }
    }

    const tris = delaunay(pts);
    const seen = new Set();
    const b0 = new Path2D();
    const b1 = new Path2D();
    const b2 = new Path2D();
    for (const [a, b, c] of tris) {
      const cx = (pts[a][0] + pts[b][0] + pts[c][0]) / 3;
      const cy = (pts[a][1] + pts[b][1] + pts[c][1]) / 3;
      if (field.pebbleAt(cx, cy) < 0.35) continue;
      const edges = [[a, b], [b, c], [c, a]];
      for (const [u, v] of edges) {
        const key = u < v ? u * 100000 + v : v * 100000 + u;
        if (seen.has(key)) continue;
        seen.add(key);
        const mx = (pts[u][0] + pts[v][0]) * 0.5;
        const my = (pts[u][1] + pts[v][1]) * 0.5;
        const t = field.pebbleToneAt(mx, my);
        const target = t < 0.18 ? b0 : t < 0.52 ? b1 : b2;
        target.moveTo(pts[u][0], pts[u][1]);
        target.lineTo(pts[v][0], pts[v][1]);
      }
    }

    ctx.save();
    field.pebblePath(ctx);
    ctx.clip();
    ctx.globalAlpha = 0.2;
    ctx.lineWidth = Math.max(0.5, 0.85 * uScale);
    ctx.stroke(b0);
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = Math.max(0.65, 1.32 * uScale);
    ctx.stroke(b1);
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = Math.max(0.85, 1.9 * uScale);
    ctx.stroke(b2);
    ctx.restore();

    ctx.globalAlpha = 0.9;
    ctx.lineWidth = Math.max(0.85, 1.65 * uScale);
    field.pebblePath(ctx);
    ctx.stroke();

    const dotsFaint = new Path2D();
    const dotsStrong = new Path2D();
    for (let i = 0; i < pts.length; i++) {
      const [x, y] = pts[i];
      const isB = boundaryFlags[i];
      const t = field.pebbleToneAt(x, y);
      const h = hash2(i, 77, seed);
      if (!isB && t < 0.22) {
        if (h < 0.5) dotOnPath(dotsFaint, x, y, Math.max(0.75, 1.15 * uScale));
      } else if (isB || t >= 0.3 || h < 0.6) {
        const r = (isB ? 2.2 : 1.7 + 1.15 * t) * uScale;
        dotOnPath(dotsStrong, x, y, r);
      }
    }
    ctx.globalAlpha = 0.32;
    ctx.fill(dotsFaint);
    ctx.globalAlpha = 0.94;
    ctx.fill(dotsStrong);

    ctx.restore();
  },
};
