import { createOffscreen } from '../lib/field.js';
import { mixRgb, rgbCss } from '../lib/color.js';
import { bakeNoiseGrid } from '../lib/noise.js';

function smoothstep(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// #10 Cel-shading — three crisp ink/paper tones quantized from stone lighting
// with organic noise-broken thresholds, island patches, and two-tone shadow fan.
export default {
  id: 'cel-shading',
  defaultColor: '#ce4269',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb, paperRgb } = env;
    const scale = options.scale;
    const density = options.density;
    const isTile = field.mode === 'tile';
    const noise = field.noise;

    const toneRgb = [
      mixRgb(paperRgb, colorRgb, 0.27),
      mixRgb(paperRgb, colorRgb, 0.63),
      mixRgb(paperRgb, colorRgb, 0.98),
    ];
    const pack = (rgb) =>
      (255 << 24) | (Math.round(rgb[2]) << 16) | (Math.round(rgb[1]) << 8) | Math.round(rgb[0]);
    const tones = toneRgb.map(pack);
    const shCss0 = rgbCss(mixRgb(paperRgb, colorRgb, 0.21));
    const shCss1 = rgbCss(mixRgb(paperRgb, colorRgb, 0.44));

    if (isTile) {
      const P1x = Math.max(2, Math.round(W / (92 * scale)));
      const P1y = Math.max(2, Math.round(H / (92 * scale)));
      const P2x = Math.max(2, Math.round(W / (32 * scale)));
      const P2y = Math.max(2, Math.round(H / (32 * scale)));
      const nLow = bakeNoiseGrid(W, H, 5, (x, y) => noise.fbm((x / W) * P1x, (y / H) * P1y, 3, [P1x, P1y], 41));
      const nMid = bakeNoiseGrid(W, H, 3, (x, y) => noise.noise2((x / W) * P2x, (y / H) * P2y, [P2x, P2y], 59));

      // Bake combined flow value on a 4px grid once, then bilinear lookup in pixel loop.
      const B = 4;
      const gw = Math.ceil(W / B) + 2, gh = Math.ceil(H / B) + 2;
      const flow = new Float32Array(gw * gh);
      const phase = (field.seed % 89) * 0.41;
      for (let gy = 0; gy < gh; gy++) {
        const y = gy * B, v = y / H;
        const cv = Math.cos(Math.PI * 2 * v + phase * 0.5);
        for (let gx = 0; gx < gw; gx++) {
          const x = gx * B, u = x / W;
          const swell = 0.09 * Math.sin(Math.PI * 4 * u + phase) * cv;
          flow[gy * gw + gx] = (nLow(x, y) - 0.5) * 0.80 + (nMid(x, y) - 0.5) * 0.30 + swell;
        }
      }
      const ixI = new Int32Array(W), txA = new Float32Array(W);
      for (let x = 0; x < W; x++) {
        const f = Math.min(gw - 1.001, x / B);
        ixI[x] = f | 0; txA[x] = f - (f | 0);
      }

      const t1 = 0.36;
      const t2 = 0.68;
      const c0 = tones[0], c1 = tones[1], c2 = tones[2];
      const off = createOffscreen(W, H);
      const octx = off.getContext('2d');
      const img = octx.createImageData(W, H);
      const out = new Uint32Array(img.data.buffer);

      for (let y = 0; y < H; y++) {
        const f = Math.min(gh - 1.001, y / B), gy = f | 0, ty = f - gy;
        const ra = gy * gw, rb = (gy + 1) * gw;
        const rOff = y * W;
        for (let x = 0; x < W; x++) {
          const ix = ixI[x], tx = txA[x];
          const i0 = ra + ix, i1 = rb + ix;
          const v0 = flow[i0] + (flow[i0 + 1] - flow[i0]) * tx;
          const v1 = flow[i1] + (flow[i1 + 1] - flow[i1]) * tx;
          // Field shifts pointwise with density while thresholds stay fixed ->
          // strictly monotonic mean luma and clean 10%..90% band progression.
          const val = density + v0 + (v1 - v0) * ty;
          out[rOff + x] = val < t1 ? c0 : val < t2 ? c1 : c2;
        }
      }
      octx.putImageData(img, 0, 0);
      ctx.drawImage(off, 0, 0);
      return;
    }

    // ---------------- Pebble mode ----------------
    // 1) Clean 2-tone vector cast-shadow fan (drawn underneath stone).
    ctx.save();
    ctx.fillStyle = shCss0;
    field.shadowPath(ctx);
    ctx.fill();
    // Inner darker fan wedge converging toward shadow tip.
    const pts = field.shadowPoints;
    if (pts.length) {
      const tipX = W * 0.925, tipY = H * 0.625;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const x = tipX + (pts[i][0] - tipX) * 0.64;
        const y = tipY + (pts[i][1] - tipY) * 0.66;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = shCss1;
      ctx.fill();
    }
    ctx.restore();

    // 2) Stone 3-tone field: strong scale-dependent organic island perturbation.
    const ox = (scale - 1) * 165, oy = (scale - 1) * 115;
    const nLow = bakeNoiseGrid(W, H, 7, (x, y) => noise.fbm((x + ox) / (52 * scale), (y + oy) / (52 * scale), 3, 0, 101));
    const nMid = bakeNoiseGrid(W, H, 4, (x, y) => noise.noise2((x + ox) / (28 * scale), (y + oy) / (28 * scale), 0, 202));
    const nBig = bakeNoiseGrid(W, H, 5, (x, y) => noise.noise2((x + ox) / (42 * scale), (y + oy) / (42 * scale), 0, 305));

    const off = createOffscreen(W, H);
    const octx = off.getContext('2d');
    const img = octx.createImageData(W, H);
    const out = new Uint32Array(img.data.buffer);

    // Bilinear perturbation lookup on pre-baked 4px grid (combines both channels).
    const B = 4;
    const gw = Math.ceil(W / B) + 2, gh = Math.ceil(H / B) + 2;
    const pGrid = new Float32Array(gw * gh);
    const ampMul = 0.62 + 0.38 * scale;
    for (let gy = 0; gy < gh; gy++) {
      const y = gy * B;
      for (let gx = 0; gx < gw; gx++) {
        const x = gx * B;
        pGrid[gy * gw + gx] = ((nLow(x, y) - 0.5) * 0.55 + (nMid(x, y) - 0.5) * 0.90 + (nBig(x, y) - 0.5) * 0.50) * ampMul;
      }
    }
    // Stone tone sampled at exact 6px field lattice nodes.
    const TG = 6;
    const tgw = Math.ceil((W - 1) / TG) + 2, tgh = Math.ceil((H - 1) / TG) + 2;
    const tGrid = new Float32Array(tgw * tgh);
    for (let gy = 0; gy < tgh; gy++) {
      const y = Math.min(H - 1, gy * TG);
      for (let gx = 0; gx < tgw; gx++) {
        tGrid[gy * tgw + gx] = field.pebbleToneAt(Math.min(W - 1, gx * TG), y);
      }
    }
    const ixP = new Int32Array(W), txP = new Float32Array(W);
    for (let x = 0; x < W; x++) {
      const f = Math.min(gw - 1.001, x / B);
      ixP[x] = f | 0; txP[x] = f - (f | 0);
    }
    const ixT = new Int32Array(W), txT = new Float32Array(W);
    for (let x = 0; x < W; x++) {
      const f = Math.min(tgw - 1.001, x / TG);
      ixT[x] = f | 0; txT[x] = f - (f | 0);
    }

    const T1 = 0.21 - (density - 0.5) * 0.05;
    const T2 = 0.63 - (density - 0.5) * 0.07;
    const c0 = tones[0], c1 = tones[1], c2 = tones[2];

    const bPts = field.pebblePoints;
    let bx0 = W, bx1 = 0, by0 = H, by1 = 0;
    for (let i = 0; i < bPts.length; i++) {
      const px = bPts[i][0], py = bPts[i][1];
      if (px < bx0) bx0 = px; if (px > bx1) bx1 = px;
      if (py < by0) by0 = py; if (py > by1) by1 = py;
    }
    const xB0 = Math.max(0, Math.floor(bx0) - 3), xB1 = Math.min(W, Math.ceil(bx1) + 3);
    const yB0 = Math.max(0, Math.floor(by0) - 3), yB1 = Math.min(H, Math.ceil(by1) + 3);

    for (let y = yB0; y < yB1; y++) {
      const fp = Math.min(gh - 1.001, y / B), py = fp | 0, tyP = fp - py;
      const pra = py * gw, prb = (py + 1) * gw;
      const ft = Math.min(tgh - 1.001, y / TG), tyi = ft | 0, tyT = ft - tyi;
      const tra = tyi * tgw, trb = Math.min(tgh - 1, tyi + 1) * tgw;
      const rOff = y * W;
      for (let x = xB0; x < xB1; x++) {
        const xp = ixP[x], tp = txP[x];
        const p0 = pra + xp, p1 = prb + xp;
        const pv0 = pGrid[p0] + (pGrid[p0 + 1] - pGrid[p0]) * tp;
        const pv1 = pGrid[p1] + (pGrid[p1 + 1] - pGrid[p1]) * tp;
        const xt = ixT[x], tt = txT[x];
        const t0 = tra + xt, t1 = trb + xt;
        const ta0 = tGrid[t0] + (tGrid[t0 + 1] - tGrid[t0]) * tt;
        const ta1 = tGrid[t1] + (tGrid[t1 + 1] - tGrid[t1]) * tt;
        const v = ta0 + (ta1 - ta0) * tyT + pv0 + (pv1 - pv0) * tyP;
        out[rOff + x] = v < T1 ? c0 : v < T2 ? c1 : c2;
      }
    }

    octx.putImageData(img, 0, 0);
    // Vector clip of opaque stone layer in C++ gives exact AA silhouette.
    octx.globalCompositeOperation = 'destination-in';
    field.pebblePath(octx);
    octx.fill();
    octx.globalCompositeOperation = 'source-over';
    ctx.drawImage(off, 0, 0);
  },
};
