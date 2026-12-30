import { mixRgb, rgbCss } from '../lib/color.js';
import { hash2, mulberry32 } from '../lib/prng.js';
import { createOffscreen } from '../lib/field.js';

function smoothClosed(pts) {
  const p = new Path2D();
  const n = pts.length;
  if (n < 3) return p;
  p.moveTo((pts[n - 1][0] + pts[0][0]) * 0.5, (pts[n - 1][1] + pts[0][1]) * 0.5);
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    p.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5);
  }
  p.closePath();
  return p;
}

function makeTintFn(paperRgb, colorRgb) {
  const stops = [
    [0, mixRgb(paperRgb, colorRgb, 0.22)],
    [0.25, mixRgb(paperRgb, colorRgb, 0.44)],
    [0.5, mixRgb(paperRgb, colorRgb, 0.72)],
    [0.75, colorRgb],
    [1, mixRgb(colorRgb, [22, 15, 52], 0.24)],
  ];
  return (u) => {
    const t = Math.max(0, Math.min(1, u));
    let s = 0;
    while (s < stops.length - 2 && t > stops[s + 1][0]) s++;
    const [t0, c0] = stops[s];
    const [t1, c1] = stops[s + 1];
    const k = (t - t0) / (t1 - t0);
    return mixRgb(c0, c1, k);
  };
}

function makeGrainPattern(ctx, seed) {
  const S = 160;
  const c = createOffscreen(S, S);
  const g = c.getContext('2d');
  const rng = mulberry32((seed ^ 0x39d3a51b) >>> 0);
  g.clearRect(0, 0, S, S);
  for (let i = 0; i < 1500; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const r = 0.5 + rng() * 0.9;
    g.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(25,18,45,0.08)';
    g.fillRect(x, y, r * 1.6, r);
  }
  return ctx.createPattern(c, 'repeat');
}

export default {
  id: 'papier-decoupe',
  defaultColor: '#4b44b3',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb, paperRgb } = env;
    const { mode, density, scale, seed } = options;
    const tintAt = makeTintFn(paperRgb, colorRgb);
    const grainPat = makeGrainPattern(ctx, seed);
    const sc = Math.max(0.6, Math.min(1.7, scale));

    ctx.save();

    if (mode === 'tile') {
      // 5 broad horizontal wavy stacked paper strata, lightest at 10% -> deepest violet at 90%.
      const uMean = 0.1 + 0.78 * density;
      const k1 = Math.max(1, Math.round(1.4 / Math.sqrt(scale)));
      const k2 = k1 + 1;
      const tau = Math.PI * 2;

      const bandEdge = (x, i) => {
        const baseY = H * (0.02 + i * 0.195) + H * 0.12 * (scale - 1) * Math.sin(i * 1.9 + 0.6);
        const ampA = H * (0.022 + 0.026 * scale);
        const ampB = H * (0.004 + 0.006 * scale);
        return (
          baseY +
          ampA * Math.sin((tau * k1 * x) / W + i * 1.4 + seed * 0.21) +
          ampB * Math.sin((tau * k2 * x) / W - i * 0.9 + seed * 0.13)
        );
      };

      const makeStratum = (i) => {
        const p = new Path2D();
        const steps = 64;
        p.moveTo(-20, bandEdge(-20, i));
        for (let s = 1; s <= steps; s++) {
          const x = -20 + ((W + 40) * s) / steps;
          p.lineTo(x, bandEdge(x, i));
        }
        p.lineTo(W + 20, H + 20);
        p.lineTo(-20, H + 20);
        p.closePath();
        return p;
      };

      ctx.fillStyle = rgbCss(tintAt(uMean - 0.04));
      ctx.fillRect(0, 0, W, H);

      for (let i = 0; i < 5; i++) {
        const u = uMean + (i - 2) * (0.015 + 0.03 * Math.min(1.6, scale));
        const col = rgbCss(tintAt(u));
        const path = makeStratum(i);
        ctx.save();
        ctx.shadowColor = 'rgba(24, 16, 52, 0.28)';
        ctx.shadowBlur = 9 * sc;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = -4.5 * sc;
        ctx.fillStyle = col;
        ctx.fill(path);
        ctx.restore();

        ctx.fillStyle = col;
        ctx.fill(path);
        ctx.fillStyle = grainPat;
        ctx.fill(path);
        // Fine cut-paper edge highlight just above the cut line.
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.3)';
        ctx.lineWidth = 1;
        ctx.stroke(path);
        ctx.restore();
      }
      ctx.restore();
      return;
    }

    // ---- Pebble mode ----
    // Separate outer cut-paper shadow sheet to lower right (one whole-layer shadow).
    const shPts = field.shadowPoints;
    const shSmooth = [];
    for (let i = 0; i < shPts.length; i++) {
      const a = shPts[i];
      const b = shPts[(i + 1) % shPts.length];
      const mx = (a[0] + b[0]) * 0.5;
      const my = (a[1] + b[1]) * 0.5;
      const jx = (hash2(i, 1, seed + 71) - 0.5) * 8 * scale;
      const jy = (hash2(i, 2, seed + 71) - 0.5) * 8 * scale;
      shSmooth.push([a[0] + jx * 0.4, a[1] + jy * 0.4], [mx + jx, my + jy]);
    }
    const shadowSheet = smoothClosed(shSmooth);
    const shTint = rgbCss(tintAt(0.14 + (0.5 - density) * 0.08));
    ctx.save();
    ctx.shadowColor = 'rgba(28, 18, 58, 0.32)';
    ctx.shadowBlur = 12 * sc;
    ctx.shadowOffsetX = 4;
    ctx.shadowOffsetY = 7 * sc;
    ctx.fillStyle = shTint;
    ctx.fill(shadowSheet);
    ctx.restore();
    ctx.fillStyle = shTint;
    ctx.fill(shadowSheet);
    ctx.fillStyle = grainPat;
    ctx.fill(shadowSheet);

    // 5 nested organic contour-cut paper sheets, bottom (deepest) to top (lightest periwinkle).
    const layers = [
      { fx: 0.45, fy: 0.5, f: 1.03, rot: 0, u: 0.98, holes: 0 },
      { fx: 0.43, fy: 0.485, f: 0.9, rot: 0.06, u: 0.74, holes: 2 },
      { fx: 0.385, fy: 0.42, f: 0.76, rot: -0.09, u: 0.5, holes: 3 },
      { fx: 0.335, fy: 0.355, f: 0.6, rot: 0.11, u: 0.27, holes: 2 },
      { fx: 0.285, fy: 0.3, f: 0.45, rot: -0.07, u: 0.07, holes: 0 },
    ];

    const basePts = field.pebblePoints;
    const ax = W * 0.45;
    const ay = H * 0.5;
    const rng = mulberry32((seed ^ 0x2f6b1d85) >>> 0);
    const densShift = (0.5 - density) * 0.14;

    layers.forEach((L, k) => {
      const cx = L.fx * W;
      const cy = L.fy * H;
      const f = L.f * (1 + (0.5 - density) * 0.06);
      const cr = Math.cos(L.rot);
      const sr = Math.sin(L.rot);
      const ampScale = Math.max(0.55, Math.min(1.9, scale));
      const lobeFreq = 2.4 / Math.sqrt(ampScale);

      const shear = (k % 2 ? 0.16 : -0.13) * (k === 0 ? 0 : 1);
      const pts = basePts.map((bp, idx) => {
        const rx = bp[0] - ax;
        const ry = bp[1] - ay;
        const sxr = rx + ry * shear;
        const tx = (sxr * cr - ry * sr) * f;
        const ty = (rx * sr + ry * cr) * f;
        const bx = cx + tx;
        const by = cy + ty;
        const ang = Math.atan2(ty, tx) || idx * 0.04;
        const n1 = field.noise.noise2(Math.cos(ang) * lobeFreq + k * 7.3, Math.sin(ang) * lobeFreq + k * 3.1, 0, 40 + k) - 0.5;
        const n2 = field.noise.noise2(Math.cos(ang) * (lobeFreq * 2.7) + k * 2.7, Math.sin(ang) * (lobeFreq * 2.7), 0, 90 + k) - 0.5;
        const bay = Math.pow(Math.abs(Math.sin(ang * (1.5 + k * 0.35) + k)), 6) - 0.3;
        const wob = 1 + n1 * 0.34 * ampScale + n2 * 0.11 * ampScale - bay * 0.1 * ampScale + (hash2(idx, k, seed) - 0.5) * 0.03;
        return [cx + (bx - cx) * wob, cy + (by - cy) * wob];
      });

      const path = smoothClosed(pts);
      // Punch organic cut-out holes revealing a darker underlying sheet (evenodd rule).
      const finalPath = new Path2D();
      finalPath.addPath(path);
      for (let h = 0; h < L.holes; h++) {
        const ha = rng() * Math.PI * 2;
        const hr = (0.22 + rng() * 0.2) * Math.min(W, H) * f;
        let hx = cx + Math.cos(ha) * hr * 1.4;
        let hy = cy + Math.sin(ha) * hr * 0.9;
        if (h === 0) {
          hx = cx + W * 0.07 * (k % 2 ? 1 : -0.4);
          hy = cy + H * 0.09;
        }
        const radX = W * (0.038 + rng() * 0.03) * f;
        const radY = radX * (0.38 + rng() * 0.22);
        if (!ctx.isPointInPath(finalPath, hx, hy)) continue;
        const hp = [];
        const nH = 14;
        for (let s = 0; s < nH; s++) {
          const a = (s / nH) * Math.PI * 2;
          const rr = 1 + (hash2(s, h + k * 9, seed + 5) - 0.5) * 0.32;
          hp.push([hx + Math.cos(a) * radX * rr, hy + Math.sin(a) * radY * rr]);
        }
        finalPath.addPath(smoothClosed(hp));
      }

      const u = L.u + densShift;
      const colRgb = tintAt(u);
      const col = rgbCss(colRgb);

      // One soft whole-layer drop shadow along cut edges (max 5 layers).
      ctx.save();
      ctx.shadowColor = 'rgba(25, 16, 55, 0.34)';
      ctx.shadowBlur = 8.5 * sc;
      ctx.shadowOffsetX = 1.8;
      ctx.shadowOffsetY = 4.5 * sc;
      ctx.fillStyle = col;
      ctx.fill(finalPath, 'evenodd');
      ctx.restore();

      ctx.fillStyle = col;
      ctx.fill(finalPath, 'evenodd');
      ctx.fillStyle = grainPat;
      ctx.fill(finalPath, 'evenodd');

      // Subtle scissor-cut paper rim highlight.
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.lineWidth = 1.1;
      ctx.stroke(finalPath);
    });

    ctx.restore();
  },
};
