import { mixRgb, rgbCss } from '../lib/color.js';
import { hash2 } from '../lib/prng.js';

const BUCKETS = 14;

// V-shaped stockinette stitch traced into three batched paths:
// under-loop shadow (wide, offset down), yarn body (medium), left-leg sheen ridge (thin).
function addStitch(under, body, sheen, x, y, sw, sh) {
  const topY = y - sh * 0.42;
  const botY = y + sh * 0.46;
  const lx = x - sw * 0.36;
  const rx = x + sw * 0.36;

  under.moveTo(lx, topY + sh * 0.13);
  under.quadraticCurveTo(x - sw * 0.2, y + sh * 0.2, x, botY + sh * 0.14);
  under.quadraticCurveTo(x + sw * 0.2, y + sh * 0.2, rx, topY + sh * 0.13);

  body.moveTo(lx, topY);
  body.quadraticCurveTo(x - sw * 0.2, y + sh * 0.06, x, botY);
  body.quadraticCurveTo(x + sw * 0.2, y + sh * 0.06, rx, topY);

  sheen.moveTo(lx - sw * 0.01, topY + sh * 0.06);
  sheen.quadraticCurveTo(x - sw * 0.22, y - sh * 0.04, x - sw * 0.08, y + sh * 0.24);
}

function makeWoolPalette(paperRgb, colorRgb) {
  const c0 = mixRgb(paperRgb, colorRgb, 0.13); // cream-melange highlight wool
  const c1 = mixRgb(paperRgb, colorRgb, 0.36); // pale blush
  const c2 = mixRgb(paperRgb, colorRgb, 0.72); // salmon coral
  const c3 = colorRgb.slice(); // carnelian terracotta
  const c4 = mixRgb(colorRgb, [28, 9, 5], 0.62); // deep rust-brown right cliff
  const stops = [
    [0, c0],
    [0.24, c1],
    [0.48, c2],
    [0.72, c3],
    [1, c4],
  ];
  const bodyCss = [];
  const underCss = [];
  const sheenCss = [];
  for (let b = 0; b < BUCKETS; b++) {
    const t = b / (BUCKETS - 1);
    let st = 0;
    while (st < stops.length - 2 && t > stops[st + 1][0]) st++;
    const [t0, col0] = stops[st];
    const [t1, col1] = stops[st + 1];
    const u = Math.max(0, Math.min(1, (t - t0) / (t1 - t0)));
    const yarn = mixRgb(col0, col1, u);
    bodyCss.push(rgbCss(yarn));
    underCss.push(rgbCss(mixRgb(yarn, [22, 7, 4], 0.58)));
    sheenCss.push(rgbCss(mixRgb(yarn, paperRgb, 0.24)));
  }
  return { bodyCss, underCss, sheenCss };
}

function strokeBuckets(ctx, paths, colors, width, alpha = 1) {
  ctx.lineWidth = width;
  ctx.globalAlpha = alpha;
  for (let b = 0; b < colors.length; b++) {
    ctx.strokeStyle = colors[b];
    ctx.stroke(paths[b]);
  }
  ctx.globalAlpha = 1;
}

export default {
  id: 'tricot',
  defaultColor: '#cd532b',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb, paperRgb } = env;
    const { mode, density, scale, seed } = options;
    const { bodyCss, underCss, sheenCss } = makeWoolPalette(paperRgb, colorRgb);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (mode === 'tile') {
      const cols = Math.max(4, Math.round(W / (16 * scale)));
      const rows = Math.max(4, Math.round(H / (13 * scale)));
      const sw = W / cols;
      const sh = H / rows;
      const under = Array.from({ length: BUCKETS }, () => new Path2D());
      const body = Array.from({ length: BUCKETS }, () => new Path2D());
      const sheen = Array.from({ length: BUCKETS }, () => new Path2D());

      // Opaque wool bed between stitches so background shows dark yarn shadow, never paper holes.
      ctx.fillStyle = underCss[Math.max(0, Math.min(BUCKETS - 1, Math.round(density * (BUCKETS - 1))))];
      ctx.fillRect(0, 0, W, H);

      const meanIdx = (0.02 + 0.99 * density) * (BUCKETS - 1);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const h1 = hash2(c, r, seed + 13);
          const h2 = hash2(c, r, seed + 29);
          const n = field.noise.noise2(((c * 3.7) / cols) * 8, ((r * 3.1) / rows) * 8, 0, 61) - 0.5;
          const idx = Math.max(0, Math.min(BUCKETS - 1, Math.round(meanIdx + (h1 - 0.5) * 2.4 + n * 2.6)));
          const x = (c + 0.5) * sw + (h2 - 0.5) * sw * 0.05;
          const y = (r + 0.5) * sh + (h1 - 0.5) * sh * 0.05;
          const u = under[idx], b = body[idx], s = sheen[idx];
          const swS = sw * 1.04;
          const shS = sh * 1.08;
          addStitch(u, b, s, x, y, swS, shS);
          // Exact torus wrap duplicates for canonical border cells (no double-stroking).
          if (c === 0) addStitch(u, b, s, x + W, y, swS, shS);
          if (c === cols - 1) addStitch(u, b, s, x - W, y, swS, shS);
          if (r === 0) addStitch(u, b, s, x, y + H, swS, shS);
          if (r === rows - 1) addStitch(u, b, s, x, y - H, swS, shS);
          if (c === 0 && r === 0) addStitch(u, b, s, x + W, y + H, swS, shS);
          if (c === cols - 1 && r === 0) addStitch(u, b, s, x - W, y + H, swS, shS);
          if (c === 0 && r === rows - 1) addStitch(u, b, s, x + W, y - H, swS, shS);
          if (c === cols - 1 && r === rows - 1) addStitch(u, b, s, x - W, y - H, swS, shS);
        }
      }

      strokeBuckets(ctx, under, underCss, sw * 0.46);
      strokeBuckets(ctx, body, bodyCss, sw * 0.3);
      strokeBuckets(ctx, sheen, sheenCss, sw * 0.1, 0.55);
      ctx.restore();
      return;
    }

    // ---- Pebble mode: outer stitches form the stair-stepped knitted silhouette ----
    const pitchX = Math.max(5, 15.5 * scale);
    const pitchY = Math.max(4, 12.6 * scale);
    const cols = Math.ceil(W / pitchX) + 2;
    const rows = Math.ceil(H / pitchY) + 2;

    const under = Array.from({ length: BUCKETS }, () => new Path2D());
    const body = Array.from({ length: BUCKETS }, () => new Path2D());
    const sheen = Array.from({ length: BUCKETS }, () => new Path2D());

    // Knitted cast shadow fan stitches (pale coral/blush wool), drawn beneath stone stitches.
    const shUnder = new Path2D();
    const shBody = new Path2D();
    const shSheen = new Path2D();
    const shUnderCol = rgbCss(mixRgb(colorRgb, paperRgb, 0.2).map((v, i) => v * 0.72 + [40, 18, 10][i] * 0.28));
    const shBodyCol = rgbCss(mixRgb(paperRgb, colorRgb, 0.46));
    const shSheenCol = rgbCss(mixRgb(paperRgb, colorRgb, 0.28));

    for (let r = -1; r < rows; r++) {
      for (let c = -1; c < cols; c++) {
        const h1 = hash2(c, r, seed + 41);
        const h2 = hash2(c, r, seed + 59);
        const x = (c + 0.5) * pitchX + (h1 - 0.5) * pitchX * 0.06;
        const y = (r + 0.5) * pitchY + (h2 - 0.5) * pitchY * 0.06;
        if (x < -pitchX || x > W + pitchX || y < -pitchY || y > H + pitchY) continue;

        const pm = field.pebbleAt(x, y);
        if (pm > 0.36) {
          const t = field.pebbleToneAt(x, y);
          // Organic wool-marled clusters of darker/lighter stitches around tonal zones.
          const mott = field.noise.noise2(x / (36 * scale), y / (32 * scale), 0, 23) - 0.5;
          const tj = Math.max(0, Math.min(1, Math.pow(t, 1.02) * 0.96 + mott * 0.22 + (h1 - 0.5) * 0.05));
          const b = Math.max(0, Math.min(BUCKETS - 1, Math.round(tj * (BUCKETS - 1))));
          addStitch(under[b], body[b], sheen[b], x, y, pitchX * 1.04, pitchY * 1.08);
        } else {
          const sh = field.shadowToneAt(x, y);
          if (sh > 0.01 && h2 < Math.min(1, sh / 0.11)) {
            addStitch(shUnder, shBody, shSheen, x, y, pitchX * 1.04, pitchY * 1.08);
          }
        }
      }
    }

    // Knitted shadow fan passes.
    ctx.strokeStyle = shUnderCol;
    ctx.lineWidth = pitchX * 0.46;
    ctx.stroke(shUnder);
    ctx.strokeStyle = shBodyCol;
    ctx.lineWidth = pitchX * 0.3;
    ctx.stroke(shBody);
    ctx.strokeStyle = shSheenCol;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = pitchX * 0.09;
    ctx.stroke(shSheen);
    ctx.globalAlpha = 1;

    // Stone: all under-loops first, then yarn bodies, then yarn sheen highlights.
    strokeBuckets(ctx, under, underCss, pitchX * 0.46);
    strokeBuckets(ctx, body, bodyCss, pitchX * 0.3);
    strokeBuckets(ctx, sheen, sheenCss, pitchX * 0.09, 0.62);

    ctx.restore();
  },
};
