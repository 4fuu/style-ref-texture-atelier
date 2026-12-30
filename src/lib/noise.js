// Tileable 2D value noise with smoothstep interpolation.
// `period` may be a number (same wrap on x and y) or [periodX, periodY] for non-square tiles.
export function createNoise2D(seed = 1) {
  const s0 = (seed | 0) ^ 0x51f15eed;

  function lattice(ix, iy, period, salt) {
    if (period) {
      const px = Array.isArray(period) ? period[0] : period;
      const py = Array.isArray(period) ? period[1] : period;
      ix = ((ix % px) + px) % px;
      iy = ((iy % py) + py) % py;
    }
    const h0 = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(s0 ^ Math.imul(salt | 0, 2246822519), 3266489917)) | 0;
    const h1 = Math.imul(h0 ^ (h0 >>> 13), 1274126177);
    return ((h1 ^ (h1 >>> 16)) >>> 0) / 4294967296;
  }

  function noise2(x, y, period = 0, salt = 0) {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = lattice(x0, y0, period, salt);
    const b = lattice(x0 + 1, y0, period, salt);
    const c = lattice(x0, y0 + 1, period, salt);
    const d = lattice(x0 + 1, y0 + 1, period, salt);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy; // [0,1]
  }

  function fbm(x, y, octaves = 3, period = 0, salt = 0) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let freq = 1;
    const n = Math.max(1, Math.floor(octaves));
    for (let o = 0; o < n; o++) {
      const p = period
        ? (Array.isArray(period) ? [period[0] * freq, period[1] * freq] : period * freq)
        : 0;
      sum += amp * noise2(x * freq, y * freq, p, salt + o * 17);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm; // [0,1]
  }

  return { noise2, fbm };
}

// Bake a coarse sampler so per-pixel callers avoid millions of noise evaluations.
export function bakeNoiseGrid(w, h, cellSize, noiseFn) {
  const gw = Math.ceil(w / cellSize) + 2;
  const gh = Math.ceil(h / cellSize) + 2;
  const grid = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      grid[gy * gw + gx] = noiseFn(gx * cellSize, gy * cellSize);
    }
  }
  const maxFx = gw - 1.001;
  const maxFy = gh - 1.001;
  return function sample(x, y) {
    const fx = Math.max(0, Math.min(maxFx, x / cellSize));
    const fy = Math.max(0, Math.min(maxFy, y / cellSize));
    const ix = fx | 0;
    const iy = fy | 0;
    const tx = fx - ix;
    const ty = fy - iy;
    const i00 = iy * gw + ix;
    const a = grid[i00];
    const b = grid[i00 + 1];
    const c = grid[i00 + gw];
    const d = grid[i00 + gw + 1];
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
}
