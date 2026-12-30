import { rgbCss } from '../lib/color.js';
import { hash2, mulberry32 } from '../lib/prng.js';

// Hand-drawn polyline appended to a Path2D with slight seeded wobble.
function addWobblyPolyline(path, pts, wobble, seed, closed) {
  const n = pts.length;
  if (n < 2) return;
  for (let i = 0; i < n - 1; i++) {
    const x0 = pts[i][0], y0 = pts[i][1];
    const x1 = pts[i + 1][0], y1 = pts[i + 1][1];
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const steps = Math.max(2, Math.min(20, Math.round(len / 10)));
    for (let s = (i === 0 ? 0 : 1); s <= steps; s++) {
      const t = s / steps;
      const env = Math.sin(Math.PI * t);
      const off = (hash2(i * 31 + s, seed & 1023, seed) - 0.5) * 2 * wobble * (0.45 + 0.55 * env);
      const px = x0 + dx * t + nx * off;
      const py = y0 + dy * t + ny * off;
      if (i === 0 && s === 0) path.moveTo(px, py);
      else path.lineTo(px, py);
    }
  }
  if (closed) path.closePath();
}

// Tapered ink/graphite sliver (fuller middle, needle ends).
function addTaperedSegment(path, x0, y0, x1, y1, width, seed, salt) {
  const dx = x1 - x0, dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const segs = 7;
  path.moveTo(x0, y0);
  for (let s = 1; s <= segs; s++) {
    const t = s / segs;
    const taper = Math.sin(Math.PI * Math.pow(t, 0.85));
    const hw = 0.5 * width * taper;
    const bend = (hash2(salt, s, seed) - 0.5) * width * 0.3 * Math.sin(Math.PI * t);
    path.lineTo(x0 + dx * t + nx * (hw + bend), y0 + dy * t + ny * (hw + bend));
  }
  for (let s = segs - 1; s >= 1; s--) {
    const t = s / segs;
    const taper = Math.sin(Math.PI * Math.pow(t, 0.85));
    const hw = 0.5 * width * taper;
    const bend = (hash2(salt, s, seed) - 0.5) * width * 0.3 * Math.sin(Math.PI * t);
    path.lineTo(x0 + dx * t - nx * (hw - bend), y0 + dy * t - ny * (hw - bend));
  }
  path.closePath();
}

export default {
  id: 'trait',
  defaultColor: '#2c2b2c',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb } = env;
    const { scale, seed, density, mode } = options;
    const ink = rgbCss(colorRgb);
    const rng = mulberry32((seed ^ 0x51a7) >>> 0);

    ctx.save();
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (mode === 'tile') {
      // Flowing slightly wavy parallel ink lines; weight grows with density (10->90%).
      const targetPitch = 10.5 * scale;
      const rows = Math.max(3, Math.round(H / targetPitch));
      const pitch = H / rows;
      const lineWidth = Math.max(0.35, pitch * (0.035 + 0.87 * density));
      ctx.lineWidth = lineWidth;

      const path = new Path2D();
      const cycles = 1 + Math.floor(1.2 / Math.max(0.4, scale)); // integer cycles -> seamless x wrap
      for (let r = -2; r <= rows + 2; r++) {
        const rr = ((r % rows) + rows) % rows;
        const baseY = r * pitch + pitch * 0.5;
        const phase = hash2(rr, 17, seed) * Math.PI * 2;
        const amp = (1.3 + 1.7 * hash2(rr, 91, seed)) * scale * (pitch / (10.5 * scale));
        for (let x = -pitch; x <= W + pitch; x += Math.max(3, 7 * scale)) {
          const y = baseY
            + amp * Math.sin((2 * Math.PI * cycles * x) / W + phase)
            + amp * 0.35 * Math.sin((2 * Math.PI * (cycles + 2) * x) / W + phase * 1.7);
          if (x <= -pitch + 0.001) path.moveTo(x, y);
          else path.lineTo(x, y);
        }
      }
      ctx.stroke(path);
      ctx.restore();
      return;
    }

    // ---- Pebble mode: graphite contour, angular facets, fissures, outline shadow ----
    const uScale = (W / 640) * scale;
    const lightW = Math.max(0.75, 1.3 * uScale);
    const midW = Math.max(0.95, 2.05 * uScale);
    const heavyW = Math.max(1.3, 3.0 * uScale);

    // 1) Cast shadow as fine contour outline + inner parallel sketch lines.
    const shPts = field.shadowPoints.map(([x, y]) => [x, y]);
    const shadowOutline = new Path2D();
    addWobblyPolyline(shadowOutline, shPts, 0.75 * uScale, seed ^ 0x11, true);
    ctx.globalAlpha = 0.88;
    ctx.lineWidth = lightW * 1.15;
    ctx.stroke(shadowOutline);

    // Two clean inner contour ribs crossing the fan interior (reference fine outline fan).
    const innerA = [[0.61 * W, 0.772 * H], [0.77 * W, 0.70 * H], [0.865 * W, 0.595 * H], [0.935 * W, 0.62 * H]];
    const innerB = [[0.40 * W, 0.802 * H], [0.63 * W, 0.785 * H], [0.80 * W, 0.70 * H], [0.90 * W, 0.65 * H]];
    const innerPath = new Path2D();
    addWobblyPolyline(innerPath, innerA, 0.7 * uScale, seed ^ 0x21, false);
    addWobblyPolyline(innerPath, innerB, 0.7 * uScale, seed ^ 0x22, false);
    ctx.globalAlpha = 0.76;
    ctx.lineWidth = lightW;
    ctx.stroke(innerPath);

    // Fine converging fan sketch lines (thin, evenly spaced inside the fan body).
    const fanRibs = new Path2D();
    for (let i = 0; i < 6; i++) {
      const t = (i + 0.5) / 6;
      const bx = (0.56 + 0.22 * t) * W;
      const by = (0.79 - 0.045 * t) * H;
      const mx = (0.84 + 0.07 * t) * W;
      const my = (0.59 + 0.075 * t) * H;
      addWobblyPolyline(fanRibs, [[bx, by], [mx, my]], 0.5 * uScale, seed ^ (0x30 + i), false);
    }
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = lightW * 0.72;
    ctx.stroke(fanRibs);

    // 2) Stone interior clipped to silhouette: planar facet network.
    ctx.save();
    field.pebblePath(ctx);
    ctx.clip();

    const b = (fx, fy, k) => [
      fx * W + (hash2(k, 3, seed) - 0.5) * 7 * uScale,
      fy * H + (hash2(k, 7, seed) - 0.5) * 7 * uScale,
    ];
    const a = b(0.158, 0.335, 1);
    const bn = b(0.285, 0.285, 2);
    const c = b(0.222, 0.42, 3);
    const d = b(0.122, 0.552, 4);
    const e = b(0.405, 0.352, 5);
    const f = b(0.632, 0.236, 6);
    const g = b(0.598, 0.465, 7);
    const h = b(0.646, 0.724, 8);
    const ii = b(0.362, 0.788, 9);
    const j = b(0.536, 0.772, 10);
    const k = b(0.742, 0.758, 11);
    const ridge = b(0.61, 0.142, 12);

    const heavyEdges = [[d, c], [c, e], [e, f], [g, h], [ii, j], [j, h]];
    const midEdges = [[a, bn], [a, c], [ridge, f], [f, g], [j, k], [d, ii], [h, k]];
    const lightEdges = [[bn, e], [ii, h]];

    const heavyPath = new Path2D();
    const midPath = new Path2D();
    const lightPath = new Path2D();
    heavyEdges.forEach(([p, q], i) => addWobblyPolyline(heavyPath, [p, q], 1.2 * uScale, seed ^ (0x100 + i), false));
    midEdges.forEach(([p, q], i) => addWobblyPolyline(midPath, [p, q], 1.0 * uScale, seed ^ (0x200 + i), false));
    lightEdges.forEach(([p, q], i) => addWobblyPolyline(lightPath, [p, q], 0.8 * uScale, seed ^ (0x300 + i), false));

    ctx.globalAlpha = 0.94;
    ctx.lineWidth = heavyW;
    ctx.stroke(heavyPath);
    ctx.globalAlpha = 0.88;
    ctx.lineWidth = midW;
    ctx.stroke(midPath);
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = lightW;
    ctx.stroke(lightPath);

    // Sharp tapered fissures mostly in mid/dark zones (highlight kept sparse like reference).
    const fissures = new Path2D();
    for (let i = 0; i < 16; i++) {
      const x = (0.13 + 0.66 * rng()) * W;
      const y = (0.16 + 0.62 * rng()) * H;
      const t = field.pebbleToneAt(x, y);
      if (t < 0.24) continue;
      const len = (22 + 48 * rng()) * uScale * (0.8 + 0.3 * t);
      const ang = (rng() < 0.5 ? -0.95 : 0.85) + (rng() - 0.5) * 0.55;
      const w = (1.1 + 1.6 * t) * uScale;
      addTaperedSegment(fissures, x, y, x + Math.cos(ang) * len, y + Math.sin(ang) * len, w, seed, i + 200);
    }
    ctx.globalAlpha = 0.86;
    ctx.fill(fissures);

    // Angular tapered fissure clusters along dark lower-left core & steep right cliff.
    const coreLines = new Path2D();
    for (let i = 0; i < 130; i++) {
      const x = (0.12 + 0.68 * rng()) * W;
      const y = (0.15 + 0.65 * rng()) * H;
      const t = field.pebbleToneAt(x, y);
      if (t < 0.64) continue;
      const fx = x / W;
      const baseAng = fx > 0.58 ? -1.28 : -0.72;
      const ang = baseAng + (rng() - 0.5) * 0.65;
      const len = (16 + 34 * rng()) * uScale;
      addTaperedSegment(coreLines, x, y, x + Math.cos(ang) * len, y + Math.sin(ang) * len, (1.4 + 1.4 * rng()) * uScale, seed, i + 1200);
    }
    ctx.globalAlpha = 0.8;
    ctx.fill(coreLines);

    ctx.restore(); // unclip from stone

    // 3) Outer graphite contour: continuous wobbly stroke + heavier right/bottom emphasis.
    const pts = field.pebblePoints;
    const contourAll = new Path2D();
    addWobblyPolyline(contourAll, pts, 0.8 * uScale, seed ^ 0x999, true);
    ctx.globalAlpha = 0.92;
    ctx.lineWidth = midW * 1.1;
    ctx.stroke(contourAll);

    const heavyContour = new Path2D();
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const p0 = pts[i], p1 = pts[(i + 1) % n];
      const my = (p0[1] + p1[1]) * 0.5 / H;
      const mx = (p0[0] + p1[0]) * 0.5 / W;
      if (my > 0.64 || mx > 0.75) {
        heavyContour.moveTo(p0[0], p0[1]);
        heavyContour.lineTo(p1[0], p1[1]);
      }
    }
    ctx.globalAlpha = 0.88;
    ctx.lineWidth = heavyW * 0.92;
    ctx.stroke(heavyContour);

    ctx.restore();
  },
};
