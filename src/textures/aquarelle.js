import { createOffscreen } from '../lib/field.js';
import { hash2 } from '../lib/prng.js';

const LUT_N = 1024;
const TH = [0.10, 0.23, 0.37, 0.60, 0.78];
const ADD = [0.05, 0.11, 0.15, 0.17, 0.18];
const RIM = [0.036, 0.042, 0.048, 0.054, 0.06];

function smoothstep(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Beer-Lambert optical-depth LUT: rich mint at pale washes and deep teal/navy
// cores beyond pure ink concentration (never chalky, never flat pure cyan).
function buildWashLut(colorRgb, paperRgb) {
  const lut = new Uint32Array(LUT_N + 1);
  const lr = Math.log(Math.max(1.5, colorRgb[0]) / Math.max(1, paperRgb[0]));
  const lg = Math.log(Math.max(1.5, colorRgb[1]) / Math.max(1, paperRgb[1]));
  const lb = Math.log(Math.max(1.5, colorRgb[2]) / Math.max(1, paperRgb[2]));
  for (let i = 0; i <= LUT_N; i++) {
    const c = i / LUT_N;
    const d = c * (0.85 + 1.35 * c);
    const r = Math.min(255, Math.max(0, Math.round(paperRgb[0] * Math.exp(d * lr))));
    const g = Math.min(255, Math.max(0, Math.round(paperRgb[1] * Math.exp(d * lg))));
    const b = Math.min(255, Math.max(0, Math.round(paperRgb[2] * Math.exp(d * lb))));
    lut[i] = (255 << 24) | (b << 16) | (g << 8) | r;
  }
  return lut;
}

// Combined glaze-stack curve over warped coordinate u in [-0.25, 1.25].
// Base glaze never drops below pale mint, so washes overlap without paper holes.
function buildGlazeCurve() {
  const N = 4096;
  const arr = new Float32Array(N);
  const scaleU = (N - 1) / 1.5;
  for (let i = 0; i < N; i++) {
    const u = -0.25 + i / scaleU;
    let c = 0.115 + 0.03 * Math.max(-0.2, Math.min(1.2, u));
    for (let L = 0; L < 5; L++) {
      const d = u - TH[L];
      if (d > -0.005) {
        const cov = d >= 0.005 ? 1 : smoothstep(-0.005, 0.005, d);
        c += ADD[L] * cov;
        const r = 1 - Math.abs(d - 0.007) / 0.012;
        if (r > 0) c += RIM[L] * r * r;
      }
    }
    arr[i] = c;
  }
  return { arr, scaleU: N - 1, span: 1.5 };
}

function buildToothTable(seed) {
  const tbl = new Float32Array(256 * 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) tbl[(y << 8) | x] = hash2(x, y, seed ^ 0x55aa);
  }
  return tbl;
}

// #14 Aquarelle — 5 layered translucent Beer-Lambert glazes with smooth lumpy
// wet edges, pigment bloom rims, paper-tooth granulation, continuous mint
// highlight wash and deep teal/navy pooled cores. Single-lookup pigment maps
// and pre-baked smooth warp grids make per-pixel rendering very fast.
export default {
  id: 'aquarelle',
  defaultColor: '#17848c',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb, paperRgb } = env;
    const scale = options.scale;
    const density = options.density;
    const isTile = field.mode === 'tile';
    const noise = field.noise;
    const washLut = buildWashLut(colorRgb, paperRgb);
    const { arr: glaze, scaleU: gMax, span: gSpan } = buildGlazeCurve();

    // Map warped coordinate index directly -> packed opaque RGB wash color.
    const U_N = 4096;
    const U_MIN = -0.25, U_SPAN = 1.5;
    const colorMap = new Uint32Array(U_N);
    const uToIdxScale = (U_N - 1) / U_SPAN;
    for (let i = 0; i < U_N; i++) {
      const u = U_MIN + i / uToIdxScale;
      let gi = Math.round((u - U_MIN) * (gMax / gSpan));
      if (gi < 0) gi = 0; else if (gi > gMax) gi = gMax;
      let li = Math.round(glaze[gi] * LUT_N);
      if (li < 0) li = 0; else if (li > LUT_N) li = LUT_N;
      colorMap[i] = washLut[li];
    }
    void uToIdxScale;

    // Cast-shadow wash fan LUT (RGBA) indexed by shadowToneAt in [0, 0.32].
    const SH_N = 1024;
    const shMap = new Uint32Array(SH_N);
    for (let i = 0; i < SH_N; i++) {
      const sh = (i / (SH_N - 1)) * 0.32;
      const a = smoothstep(0.003, 0.036, sh) * 0.86;
      const cSh = 0.11 + sh * 0.95;
      let li = Math.round(cSh * LUT_N);
      if (li < 0) li = 0; else if (li > LUT_N) li = LUT_N;
      shMap[i] = ((Math.round(255 * a) << 24) | (washLut[li] & 0x00ffffff)) >>> 0;
    }

    const toothTbl = buildToothTable(field.seed | 0);

    // Bake ONE combined smooth warp grid directly from noise at 4px lattice nodes
    // (3 frequency bands -> lumpy multi-scale wet wash contours, no intermediate
    // sampler closures and no per-pixel noise function calls).
    const B = 4;
    const gw = Math.ceil(W / B) + 2, gh = Math.ceil(H / B) + 2;
    const warpGrid = new Float32Array(gw * gh);
    const P_lx = Math.max(2, Math.round(W / (150 * scale)));
    const P_ly = Math.max(2, Math.round(H / (64 * scale)));
    const P_mx = Math.max(2, Math.round(W / (34 * scale)));
    const P_my = Math.max(2, Math.round(H / (24 * scale)));
    const P_px = Math.max(2, Math.round(W / (50 * scale)));
    const P_py = Math.max(2, Math.round(H / (34 * scale)));

    for (let gy = 0; gy < gh; gy++) {
      const y = gy * B;
      for (let gx = 0; gx < gw; gx++) {
        const x = gx * B;
        let wl;
        if (isTile) {
          const u1 = (x / W) * P_lx, v1 = (y / H) * P_ly;
          wl = noise.fbm(u1, v1, 2, [P_lx, P_ly], 101) - 0.5;
        } else {
          wl = noise.fbm(x / (150 * scale), y / (64 * scale), 2, 0, 101) - 0.5;
        }
        let wm, wp;
        if (isTile) {
          wm = noise.noise2((x / W) * P_mx, (y / H) * P_my, [P_mx, P_my], 202) - 0.5;
          wp = noise.noise2((x / W) * P_px, (y / H) * P_py, [P_px, P_py], 404) - 0.5;
        } else {
          wm = noise.noise2(x / (34 * scale), y / (24 * scale), 0, 202) - 0.5;
          wp = noise.noise2(x / (50 * scale), y / (34 * scale), 0, 404) - 0.5;
        }
        warpGrid[gy * gw + gx] = wl * 0.40 + wm * 0.30 + wp * 0.32;
      }
    }

    const ixW = new Int32Array(W), txW = new Float32Array(W);
    for (let x = 0; x < W; x++) {
      const f = Math.min(gw - 1.001, x / B);
      ixW[x] = f | 0; txW[x] = f - (f | 0);
    }
    const gFactor = (U_N - 1) / U_SPAN;
    const uBias = -U_MIN * gFactor;

    const off = createOffscreen(W, H);
    const octx = off.getContext('2d');
    const img = octx.createImageData(W, H);
    const out = new Uint32Array(img.data.buffer);

    if (isTile) {
      const uOffset = uBias;
      for (let y = 0; y < H; y++) {
        const f = Math.min(gh - 1.001, y / B), gy = f | 0, ty = f - gy;
        const ra = gy * gw, rb = (gy + 1) * gw;
        const tyOff = (y & 255) << 8;
        const stack = (y / H - 0.5) * 0.08;
        const rOff = y * W;
        for (let x = 0; x < W; x++) {
          const ix = ixW[x], tx = txW[x];
          const i0 = ra + ix, i1 = rb + ix;
          const w0 = warpGrid[i0] + (warpGrid[i0 + 1] - warpGrid[i0]) * tx;
          const w1 = warpGrid[i1] + (warpGrid[i1 + 1] - warpGrid[i1]) * tx;
          const tooth = toothTbl[tyOff | (x & 255)] - 0.5;
          const u = density + stack + w0 + (w1 - w0) * ty + tooth * 0.105;
          let ui = (u * gFactor + uOffset) | 0;
          if (ui < 0) ui = 0; else if (ui >= U_N) ui = U_N - 1;
          out[rOff + x] = colorMap[ui];
        }
      }
      octx.putImageData(img, 0, 0);
      ctx.drawImage(off, 0, 0);
      return;
    }

    // ---------------- Pebble mode ----------------
    // Stone tone and shadow tone on exact 6px field lattice.
    const TG = 6;
    const tgw = Math.ceil((W - 1) / TG) + 2, tgh = Math.ceil((H - 1) / TG) + 2;
    const tGrid = new Float32Array(tgw * tgh);
    const sGrid = new Float32Array(tgw * tgh);
    for (let gy = 0; gy < tgh; gy++) {
      const y = Math.min(H - 1, gy * TG);
      for (let gx = 0; gx < tgw; gx++) {
        const x = Math.min(W - 1, gx * TG);
        tGrid[gy * tgw + gx] = field.pebbleToneAt(x, y);
        sGrid[gy * tgw + gx] = field.shadowToneAt(x, y);
      }
    }
    const ixT = new Int32Array(W), txT = new Float32Array(W);
    for (let x = 0; x < W; x++) {
      const f = Math.min(tgw - 1.001, x / TG);
      ixT[x] = f | 0; txT[x] = f - (f | 0);
    }

    // Cast-shadow wash fan on its own transparent layer (restricted to fan bbox).
    const shOff = createOffscreen(W, H);
    const soctx = shOff.getContext('2d');
    const shImg = soctx.createImageData(W, H);
    const shOut = new Uint32Array(shImg.data.buffer);
    const shFactor = (SH_N - 1) / 0.32;
    const shPts = field.shadowPoints;
    let sxMin = W, sxMax = 0, syMin = H, syMax = 0;
    for (let i = 0; i < shPts.length; i++) {
      const px = shPts[i][0], py = shPts[i][1];
      if (px < sxMin) sxMin = px; if (px > sxMax) sxMax = px;
      if (py < syMin) syMin = py; if (py > syMax) syMax = py;
    }
    const pad = Math.ceil(Math.min(W, H) * 0.05);
    const xS0 = Math.max(0, Math.floor(sxMin - pad)), xS1 = Math.min(W, Math.ceil(sxMax + pad));
    const yS0 = Math.max(0, Math.floor(syMin - pad)), yS1 = Math.min(H, Math.ceil(syMax + pad));

    for (let y = yS0; y < yS1; y++) {
      const ft = Math.min(tgh - 1.001, y / TG), gy = ft | 0, ty = ft - gy;
      const tra = gy * tgw, trb = Math.min(tgh - 1, gy + 1) * tgw;
      const rOff = y * W;
      for (let x = xS0; x < xS1; x++) {
        const xt = ixT[x], tt = txT[x];
        const s0 = tra + xt, s1 = trb + xt;
        const sa = sGrid[s0] + (sGrid[s0 + 1] - sGrid[s0]) * tt;
        const sb = sGrid[s1] + (sGrid[s1 + 1] - sGrid[s1]) * tt;
        const sh = sa + (sb - sa) * ty;
        if (sh <= 0.001) {
          shOut[rOff + x] = 0;
        } else {
          const wi = Math.min(gw - 1.001, x / B) | 0;
          const wBase = ((y / B) | 0) * gw + wi;
          const shw = sh + (warpGrid[wBase] - 0.5) * 0.025;
          let si = (shw * shFactor) | 0;
          if (si < 0) si = 0; else if (si >= SH_N) si = SH_N - 1;
          shOut[rOff + x] = shMap[si];
        }
      }
    }
    soctx.putImageData(shImg, 0, 0);
    ctx.drawImage(shOff, 0, 0);

    // Stone wash field over stone bbox only, then vector silhouette clip in C++.
    const pebPts = field.pebblePoints;
    let bx0 = W, bx1 = 0, by0 = H, by1 = 0;
    for (let i = 0; i < pebPts.length; i++) {
      const px = pebPts[i][0], py = pebPts[i][1];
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
      const tyOff = (y & 255) << 8;
      const rOff = y * W;
      for (let x = xB0; x < xB1; x++) {
        const xp = ixW[x], tp = txW[x];
        const p0 = pra + xp, p1 = prb + xp;
        const pv0 = warpGrid[p0] + (warpGrid[p0 + 1] - warpGrid[p0]) * tp;
        const pv1 = warpGrid[p1] + (warpGrid[p1 + 1] - warpGrid[p1]) * tp;
        const xt = ixT[x], tt = txT[x];
        const t0 = tra + xt, t1 = trb + xt;
        const ta0 = tGrid[t0] + (tGrid[t0 + 1] - tGrid[t0]) * tt;
        const ta1 = tGrid[t1] + (tGrid[t1 + 1] - tGrid[t1]) * tt;
        const rawT = ta0 + (ta1 - ta0) * tyT;
        const tooth = toothTbl[tyOff | (x & 255)] - 0.5;
        const u = rawT + pv0 + (pv1 - pv0) * tyP + tooth * 0.11;
        let ui = (u * gFactor + uBias) | 0;
        if (ui < 0) ui = 0; else if (ui >= U_N) ui = U_N - 1;
        out[rOff + x] = colorMap[ui];
      }
    }

    octx.putImageData(img, 0, 0);
    octx.globalCompositeOperation = 'destination-in';
    field.pebblePath(octx);
    octx.fill();
    octx.globalCompositeOperation = 'source-over';
    ctx.drawImage(off, 0, 0);
  },
};
