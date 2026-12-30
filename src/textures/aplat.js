import { rgbCss } from '../lib/color.js';

// #1 Aplat — single flat ink on the stone silhouette, quiet pale ink cast shadow.
// Tile mode is a uniform ink-over-paper wash at `density`; scale has no feature size.
export default {
  id: 'aplat',
  defaultColor: '#2c4ab9',

  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb } = env;
    const inkCss = rgbCss(colorRgb);

    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    if (options.mode === 'tile') {
      // Source-over alpha tint keeps the core paper tooth faintly visible.
      ctx.globalAlpha = Math.max(0, Math.min(1, options.density));
      ctx.fillStyle = inkCss;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      return;
    }

    // Quiet pale paper-ink cast shadow fan (alpha lets paper grain breathe).
    ctx.globalAlpha = 0.17;
    ctx.fillStyle = inkCss;
    field.shadowPath(ctx);
    ctx.fill();

    // Clean solid single ink on the stone silhouette.
    ctx.globalAlpha = 1;
    ctx.fillStyle = inkCss;
    field.pebblePath(ctx);
    ctx.fill();

    ctx.restore();
  },
};
