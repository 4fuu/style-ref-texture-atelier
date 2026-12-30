import { createSharedField, paintPaper } from './lib/field.js';
import { isHexColor, normalizeHex } from './lib/color.js';

export const DEFAULT_PAPER = '#f2f1ed';

function toFiniteNumber(value, fallback, name) {
  if (value === undefined) return fallback;
  if (typeof value === 'boolean' || value === null || value === '') {
    throw new TypeError(`${name} must be a finite number`);
  }
  const n = Number(value);
  if (!Number.isFinite(n)) {
    throw new TypeError(`${name} must be a finite number`);
  }
  return n;
}

/**
 * Validate and normalize render options WITHOUT touching any canvas.
 * Throws on invalid mode, non-finite density/scale/seed, or malformed hex color/paper.
 * Returns { id, mode, color, paper, density, scale, seed } (density 0..1, scale 0.15..5).
 */
export function normalizeOptions(options = {}, fallbackColor = '#2b2b2b') {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('options must be an object');
  }
  const mode = options.mode === undefined ? 'tile' : options.mode;
  if (mode !== 'tile' && mode !== 'pebble') {
    throw new Error(`Invalid mode: ${String(mode)} (expected 'tile' or 'pebble')`);
  }

  const density = Math.max(0, Math.min(1, toFiniteNumber(options.density, 0.5, 'density')));
  const scale = Math.max(0.15, Math.min(5, toFiniteNumber(options.scale, 1, 'scale')));
  const seed = Math.trunc(toFiniteNumber(options.seed, 1, 'seed'));

  const rawColor = options.color === undefined ? fallbackColor : options.color;
  const colorCandidate = rawColor || '#2b2b2b';
  if (!isHexColor(colorCandidate)) {
    throw new Error(`Invalid hex color: ${String(colorCandidate)}`);
  }
  const rawPaper = options.paper === undefined ? DEFAULT_PAPER : options.paper;
  if (!isHexColor(rawPaper)) {
    throw new Error(`Invalid hex paper color: ${String(rawPaper)}`);
  }

  return {
    id: typeof options.id === 'string' ? options.id : '',
    mode,
    color: normalizeHex(colorCandidate),
    paper: normalizeHex(rawPaper, DEFAULT_PAPER),
    density,
    scale,
    seed,
  };
}

function isCanvasLike(target) {
  return (
    target !== null &&
    typeof target === 'object' &&
    typeof target.getContext === 'function' &&
    typeof target.width === 'number' &&
    typeof target.height === 'number'
  );
}

/**
 * Render a single texture descriptor onto a normal 2D <canvas>.
 * Validation runs before touching targetCanvas; draws paper + shared field + descriptor marks.
 * Returns targetCanvas synchronously for sync descriptors (or a Promise resolving to it).
 */
export function renderWithDescriptor(targetCanvas, descriptor, options = {}) {
  if (!isCanvasLike(targetCanvas)) {
    throw new TypeError('targetCanvas must be a <canvas> element');
  }
  if (!descriptor || typeof descriptor.render !== 'function') {
    throw new TypeError('descriptor must provide a render(env) function');
  }

  // Validate all options before acquiring context or clearing target.
  const opts = normalizeOptions(options, descriptor.defaultColor || '#2b2b2b');
  opts.id = opts.id || descriptor.id || '';

  const ctx = targetCanvas.getContext('2d');
  if (!ctx) throw new Error('Could not acquire 2D context from targetCanvas');

  const W = targetCanvas.width;
  const H = targetCanvas.height;

  ctx.save();
  let out;
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.shadowColor = 'rgba(0,0,0,0)';
    ctx.clearRect(0, 0, W, H);
    if (W > 0 && H > 0) {
      paintPaper(ctx, W, H, opts.paper, opts.seed);

      const field = createSharedField({
        width: W,
        height: H,
        mode: opts.mode,
        density: opts.density,
        scale: opts.scale,
        seed: opts.seed,
        color: opts.color,
        paper: opts.paper,
      });

      const env = {
        ctx,
        width: W,
        height: H,
        field,
        options: opts,
        colorRgb: field.colorRgb,
        paperRgb: field.paperRgb,
      };
      out = descriptor.render(env);
    }
  } finally {
    ctx.restore();
  }

  if (out && typeof out.then === 'function') {
    return Promise.resolve(out).then(() => targetCanvas);
  }
  return targetCanvas;
}
