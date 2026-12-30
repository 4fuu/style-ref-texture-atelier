import { renderMaterial, getTextureDefaultColor } from './renderer.js';
import { normalizeOptions } from './core-render.js';
import { createOffscreen } from './lib/field.js';

export { renderSwatchStrip } from './swatch-strip.js';

export const MAX_MATERIAL_TILES = 160;

// Insertion-ordered Map used as an LRU: oldest key is always first.
const tileCache = new Map();
let hits = 0;
let misses = 0;
let scratch = null;

/**
 * Synchronous PNG data URL for a material tile, cached by normalized options + size.
 * Re-renders in mode:'tile' on a shared scratch canvas on cache miss; safe for CSS background-image.
 */
export function getMaterialTileURL(options, width = 360, height = 360) {
  const w = Math.max(1, Math.round(Number(width)));
  const h = Math.max(1, Math.round(Number(height)));
  if (!Number.isFinite(w) || !Number.isFinite(h)) {
    throw new TypeError('Tile width and height must be finite numbers');
  }

  // Normalize before lookup so equivalent option objects share one cache entry.
  const opts = normalizeOptions({ ...(options || {}), mode: 'tile' }, getTextureDefaultColor(options && options.id));
  if (!opts.id) {
    throw new Error('getMaterialTileURL requires options.id');
  }
  const key = JSON.stringify([w, h, opts.id, opts.color, opts.paper, opts.density, opts.scale, opts.seed]);

  if (tileCache.has(key)) {
    const url = tileCache.get(key);
    // Refresh recency on hit.
    tileCache.delete(key);
    tileCache.set(key, url);
    hits++;
    return url;
  }

  if (!scratch) scratch = createOffscreen(w, h);
  if (scratch.width !== w || scratch.height !== h) {
    scratch.width = w;
    scratch.height = h;
  }
  renderMaterial(scratch, { ...opts, mode: 'tile' });
  const url = scratch.toDataURL('image/png');

  tileCache.set(key, url);
  misses++;
  while (tileCache.size > MAX_MATERIAL_TILES) {
    tileCache.delete(tileCache.keys().next().value);
  }
  return url;
}

export function clearMaterialCache() {
  tileCache.clear();
  hits = 0;
  misses = 0;
}

// Diagnostic helper (documented in docs/TEXTURE_API.md).
export function getMaterialCacheStats() {
  return {
    size: tileCache.size,
    maxSize: MAX_MATERIAL_TILES,
    hits,
    misses,
  };
}
