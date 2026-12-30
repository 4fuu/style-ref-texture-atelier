import { mixRgb, rgbCss } from '../lib/color.js';
import { hash2, mulberry32 } from '../lib/prng.js';
import { createOffscreen } from '../lib/field.js';

// Tapered, curved chisel gouge slit: sharp pointed ends and an asymmetric curved belly.
function addSlit(path, cx, cy, angle, len, wid, curve) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const nx = -dy;
  const ny = dx;
  const hx = dx * len * 0.5;
  const hy = dy * len * 0.5;
  const sag = curve * len;
  const c1a = 2 * (sag + wid * 0.52);
  const c2a = 2 * (sag - wid * 0.46);
  const shift = -len * 0.09;
  const c1x = cx + dx * shift + nx * c1a;
  const c1y = cy + dy * shift + ny * c1a;
  const c2x = cx + dx * (shift * 1.4) + nx * c2a;
  const c2y = cy + dy * (shift * 1.4) + ny * c2a;
  path.moveTo(cx - hx, cy - hy);
  path.quadraticCurveTo(c1x, c1y, cx + hx, cy + hy);
  path.quadraticCurveTo(c2x, c2y, cx - hx, cy - hy);
  path.closePath();
}

// Small organic ink fleck polygon batched via rects/quads.
function addFleck(path, x, y, r, h) {
  const w = r * (0.7 + h * 0.9);
  path.rect(x - w * 0.5, y - r * 0.5, w, r);
}

function pinholeGrain(path, W, H, seed, salt, count) {
  const rng = mulberry32((seed ^ salt) >>> 0);
  for (let i = 0; i < count; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const s = 0.8 + rng() * 1.5;
    addFleck(path, x, y, s, rng());
  }
}

function buildStoneBlock(ctx, field, colorRgb, seed, scale) {
  const off = createOffscreen(ctx.canvas.width, ctx.canvas.height);
  const o = off.getContext('2d');
  const pts = field.pebblePoints;
  o.fillStyle = rgbCss(colorRgb);
  o.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const next = pts[(i + 1) % pts.length];
    let nx = next[1] - prev[1];
    let ny = -(next[0] - prev[0]);
    const l = Math.hypot(nx, ny) || 1;
    nx /= l;
    ny /= l;
    const j = (hash2(i, 19, seed) - 0.5) * 3.6 * scale;
    const x = pts[i][0] + nx * j;
    const y = pts[i][1] + ny * j;
    if (i === 0) o.moveTo(x, y);
    else o.lineTo(x, y);
  }
  o.closePath();
  o.fill();
  return { off, o };
}

export default {
  id: 'linogravure',
  defaultColor: '#821f38',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb, paperRgb } = env;
    const { mode, density, scale, seed } = options;
    const inkCss = rgbCss(colorRgb);
    const p = Math.max(4.5, 14 * scale);

    if (mode === 'tile') {
      const off = createOffscreen(W, H);
      const o = off.getContext('2d');
      o.fillStyle = inkCss;
      o.fillRect(0, 0, W, H);

      o.globalCompositeOperation = 'destination-out';
      o.fillStyle = '#000';

      const rows = Math.max(4, Math.round(H / p));
      const P = H / rows;
      // Exact ink target fraction -> strict, evenly spaced coverage progression 10..90%.
      const inkTarget = 0.12 + 0.85 * density;
      const carveF = 1 - inkTarget;
      const k1 = Math.max(1, Math.round(2 / Math.sqrt(scale)));
      const k2 = k1 * 2 + 1;
      const tau = Math.PI * 2;

      for (let r = 0; r < rows; r++) {
        const baseY = (r + 0.5) * P;
        const ph = r * 1.37 + seed * 0.13;
        const amp1 = P * 0.17 * Math.min(1.4, Math.sqrt(scale));
        const amp2 = P * 0.07;
        const wave = (x) =>
          amp1 * Math.sin((tau * k1 * x) / W + ph) + amp2 * Math.sin((tau * k2 * x) / W - ph * 0.7);

        // Continuous carved paper channel of exact mean width -> deterministic coverage control.
        const chW = carveF * P * 0.86;
        const strip = new Path2D();
        const steps = 72;
        for (let s = 0; s <= steps; s++) {
          const x = -12 + ((W + 24) * s) / steps;
          const y = baseY + wave(x) - chW * 0.5;
          if (s === 0) strip.moveTo(x, y);
          else strip.lineTo(x, y);
        }
        for (let s = steps; s >= 0; s--) {
          const x = -12 + ((W + 24) * s) / steps;
          const y = baseY + wave(x) + chW * 0.5;
          strip.lineTo(x, y);
        }
        strip.closePath();
        o.fill(strip);

        // Hand-carved gouge taper slits along channel edges (grainy chisel edges, sliver bridges).
        const slits = new Path2D();
        const segLen = 58 * scale;
        const stepX = segLen * 0.85;
        for (let x = -segLen; x < W + segLen; x += stepX) {
          const j = hash2(Math.round(x), r, seed + 5);
          const ang = (hash2(Math.round(x), r, seed + 9) - 0.5) * 0.12;
          const yc = baseY + wave(x) + (j - 0.5) * chW * 0.85;
          const swW = Math.max(0.4, chW * (0.45 + 0.5 * j));
          addSlit(slits, x, yc, ang, segLen * (0.7 + 0.5 * j), swW, (j - 0.5) * 0.08);

          // Short secondary side cuts in dark bands (hairline at 90%, bolder slivers at low density).
          const sideW = Math.max(0.25, P * 0.22 * Math.pow(carveF, 1.3));
          for (const sgn of [-1, 1]) {
            const yy = baseY + wave(x + 11) + sgn * (chW * 0.5 + P * 0.2);
            addSlit(slits, x + (j - 0.5) * 14, yy, ang * 0.7, (18 + 14 * j) * scale, sideW, (j - 0.5) * 0.1);
          }
        }
        o.fill(slits);
      }
      const grain = new Path2D();
      pinholeGrain(grain, W, H, seed, 0x1234567, Math.round((W * H) / 480));
      o.globalAlpha = 0.28;
      o.fill(grain);
      o.globalAlpha = 1;
      o.globalCompositeOperation = 'source-over';

      ctx.drawImage(off, 0, 0);
      return;
    }

    // ---- Pebble mode ----
    const { off, o } = buildStoneBlock(ctx, field, colorRgb, seed, scale);
    o.globalCompositeOperation = 'destination-out';
    o.fillStyle = '#000';

    const cuts = new Path2D();
    const sx = p * 2.55;
    const flowNoise = field.noise.noise2;
    const flowOffX = ((seed % 97) + 97) % 97 * 5.3;
    const flowOffY = ((seed % 53) + 53) % 53 * 7.9;
    const flowAngle = (x, y) => {
      const fx = x / W;
      const fy = y / H;
      const n = flowNoise(x / (190 * scale) + flowOffX, y / (160 * scale) + flowOffY, 0, 31) - 0.5;
      // Sweep around upper-left highlight into diagonal mid streams and horizontal-ish lower flows.
      return 0.4 + n * 1.5 - (fy - 0.42) * 0.85 + Math.sin(fx * 4.2) * 0.2;
    };

    const rows = Math.ceil(H / p) + 2;
    const cols = Math.ceil(W / sx) + 2;
    const rowShift = (hash2(5, 2, seed) - 0.5) * p * 1.5;
    for (let r = -1; r < rows; r++) {
      for (let c = -1; c < cols; c++) {
        const h1 = hash2(c, r, seed + 11);
        const h2 = hash2(c, r, seed + 23);
        const h3 = hash2(c, r, seed + 47);
        const bx = c * sx + (r & 1 ? sx * 0.5 : 0);
        const x = bx + (h1 - 0.5) * sx * 0.6;
        const y = r * p + rowShift + 4.2 * scale * Math.sin(x / (58 * scale) + r * 0.45) + (h2 - 0.5) * p * 0.25;
        if (x < -40 || x > W + 40 || y < -40 || y > H + 40) continue;
        if (field.pebbleAt(x, y) < 0.3) continue;
        const t = field.pebbleToneAt(x, y);

        const prob = Math.max(0.06, Math.min(1, 1.16 - 1.12 * t));
        if (h3 > prob) continue;

        // Wide long paper channels in highlight -> narrow short sparse cuts in dark right face.
        const wFactor = Math.max(0.06, 0.98 - 0.82 * t);
        const w = p * wFactor * (0.88 + 0.24 * h2);
        const len = sx * (1.3 + 0.5 * h1) * (0.3 + 0.88 * prob);
        const a = flowAngle(x, y) + (h1 - 0.5) * 0.11;
        const bend = (h2 - 0.5) * 0.16;
        addSlit(cuts, x, y, a, len, w, bend);
      }
    }
    o.fill(cuts);

    // Ink grain pinholes in solid burgundy zones.
    const grain = new Path2D();
    const pinCount = Math.round((W * H) / 520);
    pinholeGrain(grain, W, H, seed, 0x55aa33, pinCount);
    o.globalAlpha = 0.34;
    o.fill(grain);
    o.globalAlpha = 1;
    o.globalCompositeOperation = 'source-over';

    // Cast shadow: striped gouge fan outside stone, matching reference #16.
    ctx.save();
    ctx.fillStyle = inkCss;
    const shCuts = new Path2D();
    const shP = p * 1.08;
    const shStep = sx * 1.05;
    for (let r = -1; r * shP < H + shP; r++) {
      for (let c = 0; c * shStep < W + shStep; c++) {
        const h1 = hash2(c, r, seed + 301);
        const h2 = hash2(c, r, seed + 307);
        const x = c * shStep + (r & 1 ? shStep * 0.5 : 0) + (h1 - 0.5) * 10 * scale;
        const y = r * shP + 4 * scale * Math.sin(x / (65 * scale) + r * 0.3) + (h2 - 0.5) * 3 * scale;
        if (field.pebbleAt(x, y) > 0.15) continue;
        const sh = field.shadowToneAt(x, y);
        if (sh < 0.012) continue;
        if (h2 > Math.min(1, sh / 0.11)) continue;
        const len = shStep * (1.15 + 0.6 * h1) * Math.min(1.2, 0.55 + sh * 3.2);
        const ang = 0.07 + 0.12 * Math.sin(x / (90 * scale) + r) + (h1 - 0.5) * 0.08;
        addSlit(shCuts, x, y, ang, len, shP * (0.34 + 0.2 * sh * 3), (h2 - 0.5) * 0.05);
      }
    }
    ctx.globalAlpha = 0.92;
    ctx.fill(shCuts);

    // Scattered carved chips / stray gouge marks outside the block (signature lino print feel).
    const rng = mulberry32((seed ^ 0x6c8e9cf5) >>> 0);
    const pts = field.pebblePoints;
    const chips = new Path2D();
    for (let k = 0; k < 30; k++) {
      const idx = Math.floor(rng() * pts.length);
      const px = pts[idx][0];
      const py = pts[idx][1];
      const dx = px - W * 0.45;
      const dy = py - H * 0.5;
      const dl = Math.hypot(dx, dy) || 1;
      const dist = (6 + rng() * 48) * scale;
      const cx = px + (dx / dl) * dist;
      const cy = py + (dy / dl) * dist - (py < H * 0.3 ? rng() * 26 * scale : 0);
      if (cx < 4 || cx > W - 4 || cy < 4 || cy > H - 4) continue;
      if (field.pebbleAt(cx, cy) > 0.05) continue;
      const baseA = Math.atan2(dy, dx) + 0.5 + (rng() - 0.5) * 0.5;
      const nCuts = 1 + Math.floor(rng() * 3);
      for (let m = 0; m < nCuts; m++) {
        addSlit(
          chips,
          cx + (rng() - 0.5) * 10 * scale,
          cy + m * 5.5 * scale,
          baseA + (rng() - 0.5) * 0.2,
          (10 + rng() * 26) * scale,
          (1.4 + rng() * 2.4) * scale,
          (rng() - 0.5) * 0.14,
        );
      }
    }
    ctx.globalAlpha = 0.85;
    ctx.fill(chips);
    ctx.restore();

    ctx.drawImage(off, 0, 0);

    // Subtle carved outer ink edge.
    ctx.save();
    field.pebblePath(ctx);
    ctx.strokeStyle = rgbCss(mixRgb(colorRgb, paperRgb, 0.04));
    ctx.lineWidth = Math.max(1, 1.8 * scale);
    ctx.globalAlpha = 0.65;
    ctx.stroke();
    ctx.restore();
  },
};
