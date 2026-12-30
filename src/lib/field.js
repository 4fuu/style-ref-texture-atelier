import { parseHex, normalizeHex } from './color.js';
import { createNoise2D, bakeNoiseGrid } from './noise.js';
import { hash2 } from './prng.js';

export function createOffscreen(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

// ---------------------------------------------------------------------------
// Shared angular irregular stone geometry (16:10 reference proportions).
// Bounds in canvas fractions: x in [0.102, 0.810], y in [0.142, 0.820].
// Fixed silhouette seed so the outline is IDENTICAL for every options.seed.
// ---------------------------------------------------------------------------

const SILHOUETTE_SEED = 202604;

const CONTROL = [
  [0.132, 0.735], // bottom-left bevel
  [0.106, 0.660], // left lower flank
  [0.102, 0.545], // left flank
  [0.114, 0.430], // left upper flank
  [0.138, 0.330], // upper-left shoulder start
  [0.205, 0.245], // sloped upper-left shoulder
  [0.298, 0.195], // shoulder into ridge
  [0.395, 0.178], // uneven ridge step
  [0.470, 0.148], // ridge bump
  [0.545, 0.158], // ridge saddle
  [0.605, 0.142], // high ridge point
  [0.685, 0.190], // ridge descending right
  [0.742, 0.242], // right shoulder corner
  [0.798, 0.290], // steep right face / cliff top corner
  [0.806, 0.395], // right cliff upper
  [0.799, 0.505], // right cliff mid notch
  [0.810, 0.620], // right cliff lower
  [0.792, 0.725], // cliff foot
  [0.748, 0.786], // bottom-right bevel
  [0.640, 0.802], // settled bottom right
  [0.525, 0.814], // flatter bottom mid
  [0.410, 0.820], // bottom low point
  [0.285, 0.808], // bottom left
  [0.198, 0.785], // bottom-left rise
];

// Cast shadow fan: projects right and slightly down from stone base to x ~0.94.
const SHADOW_CONTROL = [
  [0.24, 0.775],
  [0.50, 0.765],
  [0.76, 0.735],
  [0.805, 0.545], // emerges from right cliff
  [0.862, 0.558],
  [0.942, 0.618], // outer fan tip (x ~0.94)
  [0.908, 0.668],
  [0.775, 0.775],
  [0.590, 0.832],
  [0.380, 0.830],
];

const ANCHOR_U = [0.45, 0.50]; // interior ray-cast anchor in canvas fractions

function buildOutline() {
  // Chamfer corners slightly (keeps rock facets angular), subdivide edges with tiny jitter.
  const n = CONTROL.length;
  const corners = [];
  for (let i = 0; i < n; i++) {
    const prev = CONTROL[(i - 1 + n) % n];
    const cur = CONTROL[i];
    const next = CONTROL[(i + 1) % n];
    corners.push([
      0.84 * cur[0] + 0.16 * prev[0],
      0.84 * cur[1] + 0.16 * prev[1],
    ]);
    corners.push([
      0.84 * cur[0] + 0.16 * next[0],
      0.84 * cur[1] + 0.16 * next[1],
    ]);
  }
  const out = [];
  const m = corners.length;
  for (let i = 0; i < m; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % m];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    out.push([a[0], a[1]]);
    // 2 interior subdivisions per edge with tiny fixed normal roughness
    for (let s = 1; s <= 2; s++) {
      const t = s / 3;
      const jit = (hash2(i, s, SILHOUETTE_SEED) - 0.5) * 0.0055;
      out.push([a[0] + dx * t + nx * jit, a[1] + dy * t + ny * jit]);
    }
  }
  return out;
}

const UNIT_OUTLINE = buildOutline();

// Radial boundary distance LUT from ANCHOR_U in normalized (fx, fy) space.
// Star-shaped around ANCHOR_U -> O(1) inside/d lookup by angle.
const LUT_N = 8192;
const RADIAL_LUT = new Float32Array(LUT_N);

(function buildRadialLut() {
  const [ax, ay] = ANCHOR_U;
  const m = UNIT_OUTLINE.length;
  for (let i = 0; i < LUT_N; i++) {
    const theta = (i / LUT_N) * Math.PI * 2;
    const dx = Math.cos(theta);
    const dy = Math.sin(theta);
    let best = Infinity;
    for (let j = 0; j < m; j++) {
      const p0 = UNIT_OUTLINE[j];
      const p1 = UNIT_OUTLINE[(j + 1) % m];
      const ex = p1[0] - p0[0];
      const ey = p1[1] - p0[1];
      // Solve anchor + s*d = p0 + u*e
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) continue;
      const qx = p0[0] - ax;
      const qy = p0[1] - ay;
      const s = (qx * ey - qy * ex) / den;
      const u = (qx * dy - qy * dx) / den;
      if (s > 0 && u >= -1e-6 && u <= 1 + 1e-6 && s < best) best = s;
    }
    RADIAL_LUT[i] = best;
  }
})();

export const PEBBLE_GEOMETRY = Object.freeze({
  canvasAspect: 1.6,
  bounds: Object.freeze({ left: 0.102, right: 0.81, top: 0.142, bottom: 0.82 }),
  anchor: Object.freeze(ANCHOR_U.slice()),
  shadowTip: Object.freeze([0.942, 0.618]),
  controlPoints: Object.freeze(CONTROL.map((p) => Object.freeze(p.slice()))),
  shadowControlPoints: Object.freeze(SHADOW_CONTROL.map((p) => Object.freeze(p.slice()))),
});

function radialBoundary(theta) {
  let u = (theta / (Math.PI * 2)) * LUT_N;
  u = ((u % LUT_N) + LUT_N) % LUT_N;
  const i0 = u | 0;
  const t = u - i0;
  const a = RADIAL_LUT[i0];
  const b = RADIAL_LUT[(i0 + 1) % LUT_N];
  return a + (b - a) * t;
}

// Signed pixel distance to polygon (>0 inside, <0 outside) for small convex-ish fan.
function polygonSignedDistancePx(x, y, polyPx) {
  let inside = false;
  let minD2 = Infinity;
  const n = polyPx.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polyPx[i][0], yi = polyPx[i][1];
    const xj = polyPx[j][0], yj = polyPx[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
    const ex = xj - xi;
    const ey = yj - yi;
    const wx = x - xi;
    const wy = y - yi;
    const len2 = ex * ex + ey * ey || 1e-9;
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / len2));
    const px = xi + t * ex - x;
    const py = yi + t * ey - y;
    const d2 = px * px + py * py;
    if (d2 < minD2) minD2 = d2;
  }
  const d = Math.sqrt(minD2);
  return inside ? d : -d;
}

function smoothstep01(v) {
  const t = Math.max(0, Math.min(1, v));
  return t * t * (3 - 2 * t);
}

// Soft band membership with half-width hw: 0 when x < center-hw, 1 when x > center+hw.
function band(x, center, hw) {
  return smoothstep01((x - center) / (2 * hw) + 0.5);
}

// ---------------------------------------------------------------------------
// Paper grain: cached, bounded (max 12 pattern canvases of 160x160 px).
// ---------------------------------------------------------------------------
const paperPatternCache = new Map();

function getPaperPatternCanvas(paperHex, seed) {
  const key = `${normalizeHex(paperHex, '#f2f1ed')}|${seed & 1023}`;
  let canvas = paperPatternCache.get(key);
  if (canvas) return canvas;
  const S = 160;
  canvas = createOffscreen(S, S);
  const g = canvas.getContext('2d');
  const img = g.createImageData(S, S);
  const d = img.data;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const h = hash2(x, y, (seed & 1023) + 911);
      const idx = (y * S + x) * 4;
      if (h > 0.5) {
        d[idx] = 255; d[idx + 1] = 255; d[idx + 2] = 255;
        d[idx + 3] = Math.round((h - 0.5) * 32);
      } else {
        d[idx] = 60; d[idx + 1] = 55; d[idx + 2] = 48;
        d[idx + 3] = Math.round((0.5 - h) * 22);
      }
    }
  }
  g.putImageData(img, 0, 0);
  paperPatternCache.set(key, canvas);
  if (paperPatternCache.size > 12) {
    paperPatternCache.delete(paperPatternCache.keys().next().value);
  }
  return canvas;
}

export function paintPaper(ctx, w, h, paperHex = '#f2f1ed', seed = 1) {
  const hex = normalizeHex(paperHex, '#f2f1ed');
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.shadowBlur = 0;
  ctx.fillStyle = hex;
  ctx.fillRect(0, 0, w, h);
  const pat = ctx.createPattern(getPaperPatternCanvas(hex, seed | 0), 'repeat');
  if (pat) {
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}

/**
 * Shared light/mask field passed to every texture descriptor as field.
 * See docs/TEXTURE_API.md for full semantics of every property.
 */
export function createSharedField({
  width,
  height,
  mode = 'tile',
  density = 0.5,
  scale = 1,
  seed = 1,
  color = '#2b2b2b',
  paper = '#f2f1ed',
}) {
  const W = width;
  const H = height;
  const seedInt = (seed | 0) || 1;
  const noise = createNoise2D(seedInt ^ 0x1234abcd);
  const densityBias = 0.72 + 0.56 * density; // default density 0.5 -> 1.0

  const field = {
    width: W,
    height: H,
    mode,
    density,
    scale,
    seed: seedInt,
    color: normalizeHex(color, '#2b2b2b'),
    paper: normalizeHex(paper, '#f2f1ed'),
    colorRgb: parseHex(color, [43, 43, 43]),
    paperRgb: parseHex(paper, [242, 241, 237]),
    noise,
    toneAt: null,
    pebbleToneAt: null,
    pebbleAt: null,
    shadowToneAt: null,
    pebblePath: () => {}, // no-op in tile mode
    pebblePoints: [],
    shadowPoints: [],
    shadowPath: () => {},
  };

  if (mode !== 'pebble') {
    field.toneAt = () => density;
    field.pebbleToneAt = () => 0;
    field.pebbleAt = () => 0;
    field.shadowToneAt = () => 0;
    return field;
  }

  // Contour vertices and cast-shadow fan polygon in canvas pixels.
  const pts = UNIT_OUTLINE.map(([fx, fy]) => [fx * W, fy * H]);
  const shPts = SHADOW_CONTROL.map(([fx, fy]) => [fx * W, fy * H]);
  field.pebblePoints = pts;
  field.shadowPoints = shPts;

  field.pebblePath = (ctx) => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  };

  field.shadowPath = (ctx) => {
    ctx.beginPath();
    ctx.moveTo(shPts[0][0], shPts[0][1]);
    for (let i = 1; i < shPts.length; i++) ctx.lineTo(shPts[i][0], shPts[i][1]);
    ctx.closePath();
  };

  const [axu, ayu] = ANCHOR_U;
  const penumbraPx = Math.min(W, H) * 0.042;

  // Exact analytic anti-aliased silhouette coverage at any point (O(1) radial LUT).
  function pebMaskAt(x, y) {
    const dxn = x / W - axu;
    const dyn = y / H - ayu;
    const theta = Math.atan2(dyn, dxn);
    const dNorm = Math.hypot(dxn, dyn) / radialBoundary(theta);
    const insidePx = (1 - dNorm) * Math.hypot(dxn * W, dyn * H);
    return Math.max(0, Math.min(1, 0.5 + insidePx / 1.8));
  }

  // Bake noise channels once on fine lookup grids so the tone loop does array reads only.
  const wx = W / 6.5, hy = H / 6.5;
  const gWob = bakeNoiseGrid(W, H, 10, (x, y) => noise.fbm(x / wx, y / hy, 2, 0, 11));
  const gFine = bakeNoiseGrid(W, H, 6, (x, y) => noise.noise2(x / (W / 24), y / (H / 24), 0, 17));
  const gNA = bakeNoiseGrid(W, H, 8, (x, y) => noise.noise2(x / (W / 15), y / (H / 15), 0, 51));
  const gNB = bakeNoiseGrid(W, H, 6, (x, y) => noise.fbm(x / (W / 18), y / (H / 18), 2, 0, 61));
  const gNC = bakeNoiseGrid(W, H, 8, (x, y) => noise.noise2(x / (W / 16), y / (H / 16), 0, 71));
  const gShM = bakeNoiseGrid(W, H, 10, (x, y) => noise.noise2(x / (34 * scale), y / (34 * scale), 0, 91));

  // Smooth tone & shadow grids sampled on a 6px (or 3px) lattice; pebbleAt stays exact.
  const GSTEP = W * H > 300000 ? 6 : 3;
  const tgw = Math.floor((W - 1) / GSTEP) + 2;
  const tgh = Math.floor((H - 1) / GSTEP) + 2;
  const stoneToneGrid = new Float32Array(tgw * tgh);
  const shadowGrid = new Float32Array(tgw * tgh);

  for (let gy = 0; gy < tgh; gy++) {
    const y = Math.min(H - 1, gy * GSTEP);
    const fy = y / H;
    for (let gx = 0; gx < tgw; gx++) {
      const x = Math.min(W - 1, gx * GSTEP);
      const fx = x / W;
      const idx = gy * tgw + gx;

      const wobLarge = (gWob(x, y) - 0.5) * 0.12;
      const wobFine = (gFine(x, y) - 0.5) * 0.034;

      const hlEdge = 0.255 + 0.62 * Math.max(0, fx - 0.1) + wobLarge + wobFine;
      const wMid = band(fy, hlEdge, 0.028);

      const coreEdge = 0.5 + 0.42 * Math.max(0, fx - 0.11) + wobLarge * 1.1 + wobFine;
      const wCore = band(fy, coreEdge, 0.03);

      const cliffU = fy < 0.43
        ? 0.67 - (0.1 * (fy - 0.2)) / 0.23
        : 0.575 + 0.015 * (fy - 0.43);
      const cliffEdge = cliffU + wobLarge * 1.15 - wobFine;
      const wRight = band(fx, cliffEdge, 0.026);

      const nA = gNA(x, y);
      const nB = gNB(x, y);
      const nC = gNC(x, y);
      const tHigh = 0.035 + 0.085 * nA;      // ~0.035..0.12
      const tMid = 0.25 + 0.29 * nB;         // ~0.25..0.54
      const tCore = 0.72 + 0.23 * nC;        // ~0.72..0.95
      const tFace = 0.78 + 0.17 * nA;        // ~0.78..0.95

      let t = tHigh + (tMid - tHigh) * wMid;
      t = t + (tCore - t) * wCore;
      t = t + (tFace - t) * wRight;
      stoneToneGrid[idx] = Math.max(0.02, Math.min(0.98, t * densityBias));

      let shT = 0;
      const sd = polygonSignedDistancePx(x, y, shPts);
      if (sd > -penumbraPx) {
        const fall = smoothstep01(sd / penumbraPx);
        const shMottle = 0.86 + 0.28 * gShM(x, y);
        shT = Math.min(0.28, 0.265 * fall * shMottle) * densityBias;
      }
      shadowGrid[idx] = shT;
    }
  }

  function sampleGrid(grid, x, y) {
    const cx = Math.max(0, Math.min(W - 1, x));
    const cy = Math.max(0, Math.min(H - 1, y));
    const fx = Math.min(tgw - 1.001, cx / GSTEP);
    const fy = Math.min(tgh - 1.001, cy / GSTEP);
    const ix = fx | 0;
    const iy = fy | 0;
    const tx = fx - ix;
    const ty = fy - iy;
    const i00 = iy * tgw + ix;
    const a = grid[i00];
    const b = grid[i00 + 1];
    const c = grid[i00 + tgw];
    const d = grid[i00 + tgw + 1];
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  }

  field.toneAt = (x, y) => {
    const pm = pebMaskAt(x, y);
    const shT = sampleGrid(shadowGrid, x, y) * (1 - pm);
    if (pm <= 0) return shT;
    if (pm >= 1) return sampleGrid(stoneToneGrid, x, y);
    return pm * sampleGrid(stoneToneGrid, x, y) + (1 - pm) * shT;
  };
  field.pebbleToneAt = (x, y) => (pebMaskAt(x, y) > 0.5 ? sampleGrid(stoneToneGrid, x, y) : 0);
  field.pebbleAt = (x, y) => pebMaskAt(x, y);
  field.shadowToneAt = (x, y) => {
    const pm = pebMaskAt(x, y);
    return sampleGrid(shadowGrid, x, y) * (1 - pm);
  };

  return field;
}
