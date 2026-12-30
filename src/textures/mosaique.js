import { mixRgb, rgbCss } from '../lib/color.js';
import { hash2 } from '../lib/prng.js';

// Sutherland-Hodgman clip of a flat [x0,y0,...] convex polygon by a*x + b*y <= c.
function clipHalfPlane(poly, a, b, c) {
  const out = [];
  const n = poly.length;
  if (n < 6) return out;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    const xi = poly[i];
    const yi = poly[i + 1];
    const xj = poly[j];
    const yj = poly[j + 1];
    const di = a * xi + b * yi - c;
    const dj = a * xj + b * yj - c;
    if (di <= 0) out.push(xi, yi);
    if ((di <= 0) !== (dj <= 0)) {
      const t = di / (di - dj);
      out.push(xi + (xj - xi) * t, yi + (yj - yi) * t);
    }
  }
  return out;
}

function cleanPoly(pts) {
  const out = [];
  const n = pts.length / 2;
  for (let i = 0; i < n; i++) {
    const x = pts[i * 2];
    const y = pts[i * 2 + 1];
    const pn = out.length;
    if (pn >= 2) {
      const px = out[pn - 2];
      const py = out[pn - 1];
      if ((x - px) * (x - px) + (y - py) * (y - py) < 1.1) continue;
    }
    out.push(x, y);
  }
  if (out.length >= 6) {
    const lx = out[out.length - 2];
    const ly = out[out.length - 1];
    if ((out[0] - lx) * (out[0] - lx) + (out[1] - ly) * (out[1] - ly) < 1.1) {
      out.pop();
      out.pop();
    }
  }
  return out;
}

// Softened-corner irregular polygon traced into a Path2D at (ox, oy).
function traceRoundedPoly(path, pts, ox, oy, r) {
  const n = pts.length / 2;
  if (n < 3) return;
  const vx = (k) => pts[(((k % n) + n) % n) * 2] + ox;
  const vy = (k) => pts[(((k % n) + n) % n) * 2 + 1] + oy;
  const ax = (k) => vx(k) + (vx(k - 1) - vx(k)) * r;
  const ay = (k) => vy(k) + (vy(k - 1) - vy(k)) * r;
  const bx = (k) => vx(k) + (vx(k + 1) - vx(k)) * r;
  const by = (k) => vy(k) + (vy(k + 1) - vy(k)) * r;

  path.moveTo(bx(n - 1), by(n - 1));
  for (let k = 0; k < n; k++) {
    path.lineTo(ax(k), ay(k));
    path.quadraticCurveTo(vx(k), vy(k), bx(k), by(k));
  }
  path.closePath();
}

// Build Voronoi-like tesserae polygons on a jittered staggered lattice.
function buildCells(W, H, cellPx, seed, wrap, groutPx) {
  const cols = Math.max(4, Math.round(W / cellPx));
  const rows = Math.max(4, Math.round(H / (cellPx * 0.88)));
  const cw = W / cols;
  const ch = H / rows;

  const halfG = groutPx * 0.5;
  const cells = [];

  const iStart = wrap ? 0 : -2;
  const iEnd = wrap ? cols - 1 : cols + 1;
  const jStart = wrap ? 0 : -2;
  const jEnd = wrap ? rows - 1 : rows + 1;

  const seedX = (i, j) => {
    const wi = wrap ? ((i % cols) + cols) % cols : i;
    const h = hash2(wi, j, seed + 101);
    const stag = (j & 1) ? 0.5 : 0;
    return (i + 0.5 + stag + (h - 0.5) * 0.52) * cw;
  };
  const seedY = (i, j) => {
    const wj = wrap ? ((j % rows) + rows) % rows : j;
    const h = hash2(i, wj, seed + 202);
    return (j + 0.5 + (h - 0.5) * 0.48) * ch;
  };

  for (let j = jStart; j <= jEnd; j++) {
    for (let i = iStart; i <= iEnd; i++) {
      const wi = wrap ? ((i % cols) + cols) % cols : i;
      const wj = wrap ? ((j % rows) + rows) % rows : j;
      let sx = seedX(wrap ? wi : i, wrap ? wj : j);
      let sy = seedY(wrap ? wi : i, wrap ? wj : j);
      if (wrap) {
        sx = ((sx % W) + W) % W;
        sy = ((sy % H) + H) % H;
      }

      const rad = Math.max(cw, ch) * 0.86;
      let poly = [];
      const rot = hash2(wi, wj, seed + 303) * 0.8;
      for (let k = 0; k < 8; k++) {
        const a = rot + (k / 8) * Math.PI * 2;
        poly.push(sx + Math.cos(a) * rad, sy + Math.sin(a) * rad);
      }

      for (let dj = -2; dj <= 2; dj++) {
        for (let di = -2; di <= 2; di++) {
          if (di === 0 && dj === 0) continue;
          const ni = i + di;
          const nj = j + dj;
          let nx = seedX(ni, nj);
          let ny = seedY(ni, nj);
          if (wrap) {
            nx = ((nx % W) + W) % W;
            ny = ((ny % H) + H) % H;
          }
          let dx = nx - sx;
          let dy = ny - sy;
          if (wrap) {
            dx -= Math.round(dx / W) * W;
            dy -= Math.round(dy / H) * H;
          }
          const d = Math.hypot(dx, dy);
          if (d < 1e-3) continue;
          const ux = dx / d;
          const uy = dy / d;
          // Bisector at d/2 inset by half grout width on this tessera.
          const c = (sx + dx * 0.5) * ux + (sy + dy * 0.5) * uy - halfG;
          poly = clipHalfPlane(poly, ux, uy, c);
          if (poly.length < 6) break;
        }
        if (poly.length < 6) break;
      }

      poly = cleanPoly(poly);
      if (poly.length < 6) continue;
      let cx = 0;
      let cy = 0;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let k = 0; k < poly.length; k += 2) {
        cx += poly[k];
        cy += poly[k + 1];
        if (poly[k] < minX) minX = poly[k];
        if (poly[k] > maxX) maxX = poly[k];
        if (poly[k + 1] < minY) minY = poly[k + 1];
        if (poly[k + 1] > maxY) maxY = poly[k + 1];
      }
      cx /= poly.length / 2;
      cy /= poly.length / 2;
      cells.push({ poly, cx, cy, minX, maxX, minY, maxY, wi, wj });
    }
  }
  return cells;
}

function makePalette(paperRgb, colorRgb) {
  const pale = mixRgb(paperRgb, colorRgb, 0.24);
  const lightJade = mixRgb(paperRgb, colorRgb, 0.54);
  const darkJade = mixRgb(colorRgb, [6, 22, 15], 0.64);
  const deeper = mixRgb(colorRgb, [4, 15, 11], 0.74);
  const stops = [
    [0, pale],
    [0.25, lightJade],
    [0.5, colorRgb],
    [0.8, darkJade],
    [1, deeper],
  ];
  const N = 28;
  const palette = [];
  for (let b = 0; b < N; b++) {
    const t = b / (N - 1);
    let s = 0;
    while (s < stops.length - 2 && t > stops[s + 1][0]) s++;
    const [t0, c0] = stops[s];
    const [t1, c1] = stops[s + 1];
    const u = Math.max(0, Math.min(1, (t - t0) / (t1 - t0)));
    palette.push(rgbCss(mixRgb(c0, c1, u)));
  }
  const goldA = '#e2ad3a';
  const goldB = '#d39a2c';
  return { palette, N, goldA, goldB };
}

export default {
  id: 'mosaique',
  defaultColor: '#27835d',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb, paperRgb } = env;
    const { mode, density, scale, seed } = options;
    const cellPx = Math.max(9, 25 * scale);
    const groutPx = Math.max(1.8, Math.min(5, 2.8 * Math.min(1.5, Math.max(0.6, scale))));
    const groutCss = rgbCss(mixRgb(paperRgb, colorRgb, 0.04));
    const { palette, N, goldA, goldB } = makePalette(paperRgb, colorRgb);

    const wrap = mode === 'tile';
    const cells = buildCells(W, H, cellPx, seed, wrap, groutPx);

    ctx.save();
    if (mode === 'tile') {
      ctx.fillStyle = groutCss;
      ctx.fillRect(0, 0, W, H);
    }

    const buckets = palette.map(() => new Path2D());
    const goldPathA = new Path2D();
    const goldPathB = new Path2D();
    const roundR = 0.2;

    if (mode === 'tile') {
      for (let k = 0; k < cells.length; k++) {
        const c = cells[k];
        const hGold = hash2(c.wi, c.wj, seed + 909);
        const hVar = hash2(c.wi, c.wj, seed + 707);
        let target;
        let isGold = hGold < 0.105;
        if (isGold) {
          target = null;
        } else {
          const t = Math.max(0.01, Math.min(0.99, 0.02 + 0.96 * density + (hVar - 0.5) * 0.22));
          target = buckets[Math.round(t * (N - 1))];
        }
        // Exact torus wrap duplicates near boundaries -> seamless full-bleed mosaic.
        const oxList = [0];
        const oyList = [0];
        if (c.minX < 0) oxList.push(W);
        if (c.maxX > W) oxList.push(-W);
        if (c.minY < 0) oyList.push(H);
        if (c.maxY > H) oyList.push(-H);
        for (const ox of oxList) {
          for (const oy of oyList) {
            if (isGold) {
              traceRoundedPoly(hGold < 0.052 ? goldPathA : goldPathB, c.poly, ox, oy, roundR);
            } else {
              traceRoundedPoly(target, c.poly, ox, oy, roundR);
            }
          }
        }
      }
    } else {
      // Cast-shadow tesserae first (pale jade mosaic fan on the right), then stone tesserae.
      const shadowPale = new Path2D();
      const shadowMid = new Path2D();
      const shadowDeep = new Path2D();
      const shadowGold = new Path2D();
      for (let k = 0; k < cells.length; k++) {
        const c = cells[k];
        const pm = field.pebbleAt(c.cx, c.cy);
        const hs = hash2(c.wi, c.wj, seed + 1201);
        if (pm > 0.42) {
          const t = field.pebbleToneAt(c.cx, c.cy);
          const goldH = hash2(c.wi, c.wj, seed + 909);
          if (goldH < 0.105) {
          traceRoundedPoly(goldH < 0.05 ? goldPathA : goldPathB, c.poly, 0, 0, roundR);
          } else {
          // Expand tone so right cliff / core land in deep forest jade.
          const te = Math.pow(Math.max(0, Math.min(1, t)), 0.9);
          const tv = Math.max(0, Math.min(1, te + (hs - 0.5) * 0.09));
            // Occasional deeper accent tessera in highlight like reference #17.
            const acc = t < 0.18 && hs > 0.96 ? 0.48 : tv;
            traceRoundedPoly(buckets[Math.round(acc * (N - 1))], c.poly, 0, 0, roundR);
          }
        } else {
          const sh = field.shadowToneAt(c.cx, c.cy);
          if (sh < 0.008) continue;
          if (hs > Math.min(1, sh / 0.085)) continue;
          const r = hash2(c.wi, c.wj, seed + 33);
          if (r < 0.07) traceRoundedPoly(shadowGold, c.poly, 0, 0, roundR);
          else if (r < 0.2) traceRoundedPoly(shadowDeep, c.poly, 0, 0, roundR);
          else if (r < 0.55) traceRoundedPoly(shadowMid, c.poly, 0, 0, roundR);
          else traceRoundedPoly(shadowPale, c.poly, 0, 0, roundR);
        }
      }

      ctx.fillStyle = palette[4];
      ctx.fill(shadowPale);
      ctx.fillStyle = palette[7];
      ctx.fill(shadowMid);
      ctx.fillStyle = palette[13];
      ctx.fill(shadowDeep);
      ctx.fillStyle = goldB;
      ctx.fill(shadowGold);
    }

    for (let b = 0; b < N; b++) {
      ctx.fillStyle = palette[b];
      ctx.fill(buckets[b]);
    }
    ctx.fillStyle = goldA;
    ctx.fill(goldPathA);
    ctx.fillStyle = goldB;
    ctx.fill(goldPathB);
    ctx.restore();
  },
};
