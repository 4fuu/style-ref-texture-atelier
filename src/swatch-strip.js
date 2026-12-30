import { renderMaterial, getTextureDefaultColor } from './renderer.js';
import { normalizeOptions, DEFAULT_PAPER } from './core-render.js';
import { createOffscreen, paintPaper } from './lib/field.js';
import { createNoise2D } from './lib/noise.js';

const SANS_STACK = '-apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif';
const LEVELS = [0.1, 0.3, 0.5, 0.7, 0.9];
const LABELS = ['10 %', '30 %', '50 %', '70 %', '90 %'];

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Five reference-style wavy horizontal bands (10% lightest -> 90% darkest) with
 * paper-backed pill labels. Each band is a genuine tile render at its density,
 * composited under a wavy clip and extending past the next band's deepest dip
 * so no straight rectangular patch edge is ever exposed.
 *
 * Default bands use exact densities 0.1, 0.3, 0.5, 0.7, 0.9. Only when an explicit
 * `options.bandBias` number is supplied are band densities offset by that amount
 * (clamped to [0.02, 0.98]). options.density alone never shifts default bands.
 */
export function renderSwatchStrip(targetCanvas, options = {}) {
  if (!targetCanvas || typeof targetCanvas.getContext !== 'function') {
    throw new TypeError('targetCanvas must be a <canvas> element');
  }
  const opts = normalizeOptions(options, getTextureDefaultColor(options && options.id));

  let bandBias = 0;
  if (options.bandBias !== undefined) {
    const b = Number(options.bandBias);
    if (!Number.isFinite(b)) throw new TypeError('bandBias must be a finite number');
    bandBias = b;
  }
  // Pre-validate texture id by doing a tiny tile check before mutating target:
  const probe = createOffscreen(8, 8);
  renderMaterial(probe, { ...opts, mode: 'tile', density: 0.5, bandBias: undefined });

  const W = targetCanvas.width;
  const H = targetCanvas.height;
  const ctx = targetCanvas.getContext('2d');
  if (!ctx) throw new Error('Could not acquire 2D context');

  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);
    paintPaper(ctx, W, H, opts.paper || DEFAULT_PAPER, opts.seed);

    const topMargin = H * 0.014;
    const bandPitch = (H - topMargin) / 5;
    const waveAmp = H * 0.024;
    const baseSeed = (opts.seed | 0) ^ 0x5eed;
    const noise = createNoise2D(baseSeed);

    const rawWave = (x, b) => {
      const u = (x / Math.max(1, W)) * Math.PI * 2;
      return (
        Math.sin(u * 2 + b * 1.7) * 0.55 +
        Math.sin(u * 5 - b * 2.3) * 0.28 +
        (noise.noise2(x / 92, b * 11.3, 0, 61 + b) - 0.5) * 0.7
      ) * waveAmp;
    };

    // Zero-mean wavy top contour per band.
    const STEPS = 220;
    const stepX = W / (STEPS - 1);
    const maxUp = []; // maximum upward excursion (negative deviation magnitude)
    const maxDown = []; // maximum downward excursion
    const waveCache = [];
    for (let b = 0; b < 5; b++) {
      const arr = [];
      let sum = 0;
      for (let s = 0; s <= STEPS + 2; s++) {
        const v = rawWave(s * stepX, b);
        arr.push(v);
        sum += v;
      }
      const mean = sum / arr.length;
      const centered = arr.map((v) => v - mean);
      let up = 0, down = 0;
      for (const v of centered) {
        if (-v > up) up = -v;
        if (v > down) down = v;
      }
      waveCache.push(centered);
      maxUp.push(up);
      maxDown.push(down);
    }

    const waveAt = (x, b) => {
      const arr = waveCache[b];
      const f = Math.max(0, Math.min(arr.length - 1.001, x / stepX));
      const i = f | 0;
      const t = f - i;
      return arr[i] + (arr[i + 1] - arr[i]) * t;
    };
    const bandBaseY = (b) => topMargin + b * bandPitch;
    const topY = (x, b) => bandBaseY(b) + waveAt(x, b);

    for (let b = 0; b < LEVELS.length; b++) {
      const drawY = bandBaseY(b) - maxUp[b] - 4;
      const bottomNeeded = b < 4 ? bandBaseY(b + 1) + maxDown[b + 1] + 4 : H;
      const patchH = Math.max(8, Math.ceil(bottomNeeded - drawY));
      const patch = createOffscreen(W, patchH);
      const density = Math.max(0.02, Math.min(0.98, LEVELS[b] + bandBias));
      renderMaterial(patch, {
        id: opts.id,
        mode: 'tile',
        color: opts.color,
        paper: opts.paper,
        density,
        scale: opts.scale,
        seed: opts.seed,
      });

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, topY(0, b));
      for (let s = 1; s < STEPS - 1; s++) ctx.lineTo(s * stepX, topY(s * stepX, b));
      ctx.lineTo(W, topY(W, b));
      ctx.lineTo(W, H + 8);
      ctx.lineTo(0, H + 8);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(patch, 0, drawY);
      ctx.restore();
    }

    // Paper pill labels placed strictly inside each band's interior over the pill's own
    // horizontal span (never crossing a wavy boundary or another label).
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const pillX = Math.round(W * 0.036);

    let pillH, pills;
    for (let size = Math.max(14, Math.round(H * 0.06)); size > 0; size--) {
      ctx.font = `650 ${size}px ${SANS_STACK}`;
      pillH = Math.round(size * 1.48);
      pills = LABELS.map((label, b) => {
        const pillW = Math.ceil(ctx.measureText(label).width + 2 * Math.round(size * 0.62));
        const end = pillX + pillW;
        const xs = [pillX, end];
        for (let s = Math.ceil(pillX / stepX); s * stepX < end; s++) xs.push(s * stepX);
        const top = Math.max(0, ...xs.map(x => topY(x, b)));
        const bottom = b === 4 ? H : Math.min(...xs.map(x => topY(x, b + 1)));
        return { label, pillW, cy: (top + bottom) / 2, space: bottom - top };
      });
      if (pills.every(pill => pill.space >= pillH + 6)) break;
    }
    pills.forEach(({ label, pillW, cy, space }) => {
      if (space < pillH + 6) return;
      ctx.save();
      ctx.shadowColor = 'rgba(20, 20, 18, 0.13)';
      ctx.shadowBlur = 5;
      ctx.shadowOffsetY = 1.5;
      ctx.fillStyle = opts.paper;
      roundRectPath(ctx, pillX, cy - pillH / 2, pillW, pillH, pillH / 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#181816';
      ctx.fillText(label, pillX + pillW / 2, cy + 1);
    });

    if (typeof targetCanvas.setAttribute === 'function') {
      targetCanvas.setAttribute('aria-label', `Bandes de densité croissante : ${LABELS.join(', ')}`);
    }
  } finally {
    ctx.restore();
  }
  return targetCanvas;
}
