import { rgbCss } from '../lib/color.js';

// Extract chained isoline polylines from marching-squares segments, then smooth
// midpoint stair-stepping with a small Laplacian kernel for clean vector curves.
function extractChains(grid, nx, ny, x0, y0, cell, level) {
  const raw = [];
  const map = new Map();
  const keyOf = (x, y) => (Math.round(x * 16) + 100000) + Math.round(y * 16) * 200000;

  const addSeg = (ax, ay, bx, by) => {
    const ka = keyOf(ax, ay), kb = keyOf(bx, by);
    if (ka === kb) return;
    const id = raw.length / 4;
    raw.push(ax, ay, bx, by);
    let la = map.get(ka);
    if (!la) { la = []; map.set(ka, la); }
    la.push(id);
    let lb = map.get(kb);
    if (!lb) { lb = []; map.set(kb, lb); }
    lb.push(id);
  };

  for (let iy = 0; iy < ny - 1; iy++) {
    const y = y0 + iy * cell;
    const row = iy * nx;
    for (let ix = 0; ix < nx - 1; ix++) {
      const i = row + ix;
      const v0 = grid[i], v1 = grid[i + 1], v2 = grid[i + nx + 1], v3 = grid[i + nx];
      const code =
        (v0 > level ? 1 : 0) | (v1 > level ? 2 : 0) | (v2 > level ? 4 : 0) | (v3 > level ? 8 : 0);
      if (code === 0 || code === 15) continue;

      const x = x0 + ix * cell;
      const tx = x + (cell * (level - v0)) / (v1 - v0 || 1e-12);
      const ry = y + (cell * (level - v1)) / (v2 - v1 || 1e-12);
      const bx = x + (cell * (level - v3)) / (v2 - v3 || 1e-12);
      const ly = y + (cell * (level - v0)) / (v3 - v0 || 1e-12);

      switch (code) {
        case 1: addSeg(x, ly, tx, y); break;
        case 2: addSeg(tx, y, x + cell, ry); break;
        case 3: addSeg(x, ly, x + cell, ry); break;
        case 4: addSeg(x + cell, ry, bx, y + cell); break;
        case 5: addSeg(x, ly, bx, y + cell); addSeg(tx, y, x + cell, ry); break;
        case 6: addSeg(tx, y, bx, y + cell); break;
        case 7: addSeg(x, ly, bx, y + cell); break;
        case 8: addSeg(bx, y + cell, x, ly); break;
        case 9: addSeg(tx, y, bx, y + cell); break;
        case 10: addSeg(tx, y, x + cell, ry); addSeg(bx, y + cell, x, ly); break;
        case 11: addSeg(x + cell, ry, bx, y + cell); break;
        case 12: addSeg(x + cell, ry, x, ly); break;
        case 13: addSeg(tx, y, x + cell, ry); break;
        case 14: addSeg(tx, y, x, ly); break;
      }
    }
  }

  const ns = raw.length / 4;
  const used = new Uint8Array(ns);
  const polylines = [];

  for (let s = 0; s < ns; s++) {
    if (used[s]) continue;
    used[s] = 1;
    const a0x = raw[s * 4], a0y = raw[s * 4 + 1];
    let cx = raw[s * 4 + 2], cy = raw[s * 4 + 3];
    const pts = [a0x, a0y, cx, cy];

    // Extend forward.
    for (let guard = 0; guard < 20000; guard++) {
      const cand = map.get(keyOf(cx, cy));
      if (!cand) break;
      let next = -1;
      for (let k = 0; k < cand.length; k++) {
        if (!used[cand[k]]) { next = cand[k]; break; }
      }
      if (next < 0) break;
      used[next] = 1;
      const ax = raw[next * 4], ay = raw[next * 4 + 1];
      const bx = raw[next * 4 + 2], by = raw[next * 4 + 3];
      if (keyOf(ax, ay) === keyOf(cx, cy)) { cx = bx; cy = by; }
      else { cx = ax; cy = ay; }
      pts.push(cx, cy);
    }

    // Extend backward (prepend into separate list then combine).
    const back = [];
    let bx0 = a0x, by0 = a0y;
    for (let guard = 0; guard < 20000; guard++) {
      const cand = map.get(keyOf(bx0, by0));
      if (!cand) break;
      let next = -1;
      for (let k = 0; k < cand.length; k++) {
        if (!used[cand[k]]) { next = cand[k]; break; }
      }
      if (next < 0) break;
      used[next] = 1;
      const ax = raw[next * 4], ay = raw[next * 4 + 1];
      const bx = raw[next * 4 + 2], by = raw[next * 4 + 3];
      if (keyOf(ax, ay) === keyOf(bx0, by0)) { bx0 = bx; by0 = by; }
      else { bx0 = ax; by0 = ay; }
      back.push(bx0, by0);
    }
    const ordered = [];
    for (let i = back.length - 2; i >= 0; i -= 2) ordered.push(back[i], back[i + 1]);
    for (let i = 0; i < pts.length; i++) ordered.push(pts[i]);

    const n = ordered.length / 2;
    if (n < 3) continue;
    const closed = Math.abs(ordered[0] - ordered[(n - 1) * 2]) + Math.abs(ordered[1] - ordered[(n - 1) * 2 + 1]) < 0.05;

    // Two smoothing passes.
    let cur = ordered;
    for (let pass = 0; pass < 2; pass++) {
      const nextArr = cur.slice();
      const lim = closed ? n : n - 1;
      for (let i = 0; i < lim; i++) {
        if (!closed && (i === 0 || i === n - 1)) continue;
        const ip = (i - 1 + n) % n;
        const inext = (i + 1) % n;
        nextArr[i * 2] = 0.25 * cur[ip * 2] + 0.5 * cur[i * 2] + 0.25 * cur[inext * 2];
        nextArr[i * 2 + 1] = 0.25 * cur[ip * 2 + 1] + 0.5 * cur[i * 2 + 1] + 0.25 * cur[inext * 2 + 1];
      }
      cur = nextArr;
    }
    polylines.push({ pts: cur, n: closed ? n - 1 : n, closed });
  }
  return polylines;
}

function buildFieldGrid(field, x0, y0, nx, ny, cell, evalFn) {
  const g = new Float32Array(nx * ny);
  for (let iy = 0; iy < ny; iy++) {
    const y = y0 + iy * cell;
    for (let ix = 0; ix < nx; ix++) g[iy * nx + ix] = evalFn(x0 + ix * cell, y);
  }
  return g;
}

// Rounded closed path through points (midpoint quadratic smoothing).
function addRoundedLoop(path, vx, vy) {
  const n = vx.length;
  const mx0 = (vx[n - 1] + vx[0]) * 0.5, my0 = (vy[n - 1] + vy[0]) * 0.5;
  path.moveTo(mx0, my0);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const mx = (vx[i] + vx[j]) * 0.5, my = (vy[i] + vy[j]) * 0.5;
    path.quadraticCurveTo(vx[i], vy[i], mx, my);
  }
  path.closePath();
}

// #9 Courbes — one line per altitude: smooth topographic contour isolines over
// a mounded field (nested rings on the dome, wrapping fans on cliff and base)
// plus nested contour fans in the cast shadow.
export default {
  id: 'courbes',
  defaultColor: '#6640aa',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb } = env;
    const scale = options.scale;
    const density = options.density;
    const seedPhase = (field.seed % 97) * 0.37;
    const ink = rgbCss(colorRgb);

    ctx.save();
    ctx.strokeStyle = ink;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (field.mode === 'tile') {
      // Flowing parallel topographic contours with pixel-defined spacing so both
      // square tiles and short swatch-strip band patches get clean altitude lines.
      const pitchTarget = (16.0 - 11.4 * density) * scale;
      const N = Math.max(3, Math.min(200, Math.round(H / Math.max(1.5, pitchTarget))));
      const pitch = H / N;
      const secAlpha = Math.max(0, Math.min(0.85, (density - 0.22) / 0.34));
      const steps = Math.max(96, Math.ceil(W / 3.5));
      const p1 = seedPhase, p2 = seedPhase * 1.7 + 1.1, p3 = seedPhase * 0.6 + 2.4;
      const a1 = Math.min(28 * scale, Math.max(6 * scale, H * 0.055));
      const a2 = a1 * 0.45;
      const a3 = a1 * 0.18;

      const offs = new Float32Array(steps + 1);
      for (let s = 0; s <= steps; s++) {
        const x = (s / steps) * W;
        const u = (x / W) * Math.PI * 2;
        offs[s] = a1 * Math.sin(u * 2 + p1) + a2 * Math.sin(u * 3 + p2) + a3 * Math.sin(u * 5 + p3);
      }

      const mainThin = new Path2D();
      const mainIdx = new Path2D();
      for (let k = -1; k <= N; k++) {
        const path = k % 4 === 0 ? mainIdx : mainThin;
        const y0 = k * pitch;
        for (let s = 0; s <= steps; s++) {
          const x = (s / steps) * W;
          const y = y0 + offs[s];
          if (s === 0) path.moveTo(x, y);
          else path.lineTo(x, y);
        }
      }

      const baseW = (0.95 + 1.05 * density) * Math.min(scale, 1.8);
      ctx.globalAlpha = 0.94;
      ctx.lineWidth = baseW;
      ctx.stroke(mainThin);
      ctx.lineWidth = baseW * 1.45;
      ctx.stroke(mainIdx);

      if (secAlpha > 0.01) {
        const secPath = new Path2D();
        for (let k = -1; k <= N; k++) {
          const y0 = (k + 0.5) * pitch;
          for (let s = 0; s <= steps; s++) {
            const x = (s / steps) * W;
            const y = y0 + offs[s] + Math.sin((x / W) * Math.PI * 4 + k * 0.7) * pitch * 0.04;
            if (s === 0) secPath.moveTo(x, y);
            else secPath.lineTo(x, y);
          }
        }
        ctx.globalAlpha = secAlpha;
        ctx.lineWidth = baseW * 0.68;
        ctx.stroke(secPath);
      }

      ctx.restore();
      return;
    }

    // ---------------- Pebble mode ----------------
    // 1) Cast shadow: nested rounded fan outlines converging toward the tip.
    ctx.save();
    field.shadowPath(ctx);
    ctx.clip();
    const shPts = field.shadowPoints;
    if (shPts.length) {
      const fx = W * 0.67, fy = H * 0.735;
      const K = Math.max(7, Math.round((10 + 3 * density) / Math.pow(scale, 0.3)));
      const pA = new Path2D(), pB = new Path2D();
      for (let k = 0; k < K; k++) {
        const s = 0.97 - (k / Math.max(1, K - 1)) * 0.74;
        const vx = new Array(shPts.length), vy = new Array(shPts.length);
        for (let j = 0; j < shPts.length; j++) {
          const wob = 1 + 0.025 * Math.sin(j * 2.1 + k * 0.7 + seedPhase);
          vx[j] = fx + (shPts[j][0] - fx) * s * wob;
          vy[j] = fy + (shPts[j][1] - fy) * s * wob;
        }
        addRoundedLoop(k % 3 === 0 ? pB : pA, vx, vy);
      }
      ctx.globalAlpha = 0.88;
      ctx.lineWidth = 1.45 * scale;
      ctx.stroke(pA);
      ctx.lineWidth = 2.2 * scale;
      ctx.stroke(pB);
    }
    ctx.restore();

    // 2) Stone contours: quantile altitude levels of smooth potential -> even
    // area coverage (nested rings without big holes or line jams).
    const sF = 90 * scale;
    const X0 = W * 0.065, Y0 = H * 0.085, X1 = W * 0.85, Y1 = H * 0.875;
    const cell = Math.max(3.0, 4.0 * scale);
    const nx = Math.ceil((X1 - X0) / cell) + 1;
    const ny = Math.ceil((Y1 - Y0) / cell) + 1;

    const evalStone = (x, y) => {
      const u = x / W, v = y / H;
      // Nonlinear altitude coordinate: gentle dome plateau on highlight (wide
      // contour spacing), steep slope toward right cliff and base (packed fans).
      const base = -(0.62 * (u + 2.2 * u * u) + 0.44 * (v + 1.8 * v * v));
      const mdx = (u - 0.33) / 0.17, mdy = (v - 0.34) / 0.18;
      const mound = 0.95 * Math.exp(-0.5 * (mdx * mdx + mdy * mdy));
      const n = field.noise.fbm(x / sF, y / (sF * 0.85), 3, 0, 31);
      return base + mound + (n - 0.5) * 0.16 + 0.06 * Math.sin(u * 19 + seedPhase) * Math.cos(v * 13);
    };

    const grid = buildFieldGrid(field, X0, Y0, nx, ny, cell, evalStone);
    let minF = Infinity, maxF = -Infinity;
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const x = X0 + ix * cell, y = Y0 + iy * cell;
        if (field.pebbleAt(x, y) > 0.6) {
          const val = grid[iy * nx + ix];
          if (val < minF) minF = val;
          if (val > maxF) maxF = val;
        }
      }
    }
    if (!Number.isFinite(minF) || maxF - minF < 1e-4) { minF = -3; maxF = 0; }

    ctx.save();
    field.pebblePath(ctx);
    ctx.clip();

    const N = Math.max(16, Math.min(64, Math.round((38 + 16 * density) / Math.pow(scale, 0.35))));
    const paths = [new Path2D(), new Path2D(), new Path2D()];
    const span = (maxF - minF) * 0.96;
    for (let i = 0; i < N; i++) {
      const level = maxF - ((i + 0.7) / (N + 0.3)) * span;
      const polys = extractChains(grid, nx, ny, X0, Y0, cell, level);
      for (let pi = 0; pi < polys.length; pi++) {
        const { pts, n, closed } = polys[pi];
        if (n < 2) continue;
        let tSum = 0, tCnt = 0;
        for (let k = 0; k < n; k += 3) {
          tSum += field.pebbleToneAt(pts[k * 2], pts[k * 2 + 1]);
          tCnt++;
        }
        const tAvg = tCnt ? tSum / tCnt : 0.3;
        const path = tAvg < 0.22 ? paths[0] : tAvg < 0.62 ? paths[1] : paths[2];
        path.moveTo(pts[0], pts[1]);
        for (let k = 1; k < n; k++) path.lineTo(pts[k * 2], pts[k * 2 + 1]);
        if (closed) path.closePath();
      }
    }

    const wMul = 0.92 + 0.28 * density;
    ctx.globalAlpha = 0.94;
    ctx.lineWidth = 1.25 * scale * wMul;
    ctx.stroke(paths[0]);
    ctx.lineWidth = 1.95 * scale * wMul;
    ctx.stroke(paths[1]);
    ctx.lineWidth = 3.0 * scale * wMul;
    ctx.stroke(paths[2]);
    ctx.restore();

    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 1.5 * scale;
    field.pebblePath(ctx);
    ctx.stroke();

    ctx.restore();
  },
};
