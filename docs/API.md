# Texture Atelier API

All modules are native browser ES modules with no build step and no dependencies. Serve the repository root over HTTP before importing them.

## `src/renderer.js`

### `renderMaterial(targetCanvas, options)`

Draws one texture synchronously into a normal 2D `<canvas>` and returns `targetCanvas`.

| Option | Type / default | Meaning |
| --- | --- | --- |
| `id` | string, required | Texture slug such as `'demi-teinte'` (see `TEXTURE_IDS`) |
| `mode` | `'tile'` or `'pebble'`, default `'tile'` | `'tile'` fills the whole rectangle at uniform density; `'pebble'` draws the shared stone and its cast shadow |
| `color` | hex string, default descriptor `defaultColor` | Ink color (`#rgb` or `#rrggbb`) |
| `paper` | hex string, default `'#f2f1ed'` | Paper color |
| `density` | number `0..1`, default `0.5` | Coverage in tile mode; overall ink-weight bias in pebble mode |
| `scale` | number `0.15..5`, default `1` | Feature size multiplier (`aplat` is pure flat color and has no feature size) |
| `seed` | integer, default `1` | Deterministic random seed |

Options are validated before touching `targetCanvas`. Invalid IDs, modes or non-finite numbers throw and leave previous canvas pixels unchanged. After a valid call, `getContext('2d')`, `getImageData()` and `toDataURL()` all work normally.

### Other exports

- `TEXTURE_IDS`: the 20 IDs in numeric order.
- `getTextureDefaultColor(id)`: descriptor default ink hex.
- `registerTexture(descriptor)`: registers or overrides a texture descriptor by `descriptor.id` at runtime.

## `src/catalog.js`

Exports `TEXTURES` (array of 20 metadata objects with `id`, `number`, `title`, `zhTitle`, `frenchInk`, `defaultColor`, `accentColor`, `family`, `ambiance`, `idealFor`, `madeWith`, Chinese labels, `componentHint`, `defaultDensity` and `defaultScale`), `TEXTURE_MAP`, `getTexture(id)`, `TEXTURE_IDS`, `FAMILIES` and `X_ORDER` (the original carousel order of IDs).

## `src/material-cache.js`

- `getMaterialTileURL(options, width = 360, height = 360)`: synchronously returns a cached PNG data URL for `mode: 'tile'`, backed by a 160-entry LRU cache. The result is suitable for CSS `background-image` with `background-repeat: repeat`. Pass `background-size` matching the requested dimensions to display marks at 1:1 pixel scale.
- `renderSwatchStrip(targetCanvas, options)`: paints five wavy 10 / 30 / 50 / 70 / 90% bands with paper-backed labels. Default band densities stay `0.1..0.9` regardless of `options.density` unless `options.bandBias` is explicitly supplied.
- `clearMaterialCache()` and `getMaterialCacheStats()` for cache management and diagnostics.

## `src/studio.js`

### `createComponentStudio(container, { initialState })`

Mounts the interactive seven-family component showcase into `container` and returns `{ update, getState, destroy }`.

```js
import { createComponentStudio } from './src/studio.js';

const studio = createComponentStudio(document.querySelector('#studio'), {
  initialState: { textureId: 'hachures', color: '#34404e' },
});

studio.update({ density: 0.65, seed: 12 });
studio.destroy(); // removes listeners, timers and DOM; safe to call more than once
```

`update(partial)` merges `{ textureId, color, paper, density, scale, seed, mix }` and updates material surfaces without rebuilding component DOM. Link `./styles-components.css` in the host page.

## Writing a texture module

Add `src/textures/my-texture.js` and register it in `src/textures/index.js` and `src/catalog.js` for the built-in gallery, or call `registerTexture` at runtime:

```js
import { rgbCss } from '../lib/color.js';
import { hash2 } from '../lib/prng.js';

export default {
  id: 'my-texture',
  defaultColor: '#2f5fb8',
  render(env) {
    const { ctx, width: W, height: H, field, options, colorRgb } = env;
    const pitch = 12 * options.scale;

    ctx.save();
    ctx.strokeStyle = rgbCss(colorRgb);
    ctx.lineWidth = 1 + 2 * options.density;
    ctx.beginPath();
    for (let y = pitch / 2; y < H; y += pitch) {
      for (let x = 0; x < W; x += pitch) {
        const t = field.mode === 'tile' ? options.density : field.toneAt(x, y);
        if (hash2(x | 0, y | 0, options.seed) > t) continue;
        ctx.moveTo(x, y);
        ctx.lineTo(x + pitch * 0.5 * t, y);
      }
    }
    ctx.stroke();

    if (field.mode === 'pebble') {
      field.pebblePath(ctx); // traces path only
      ctx.stroke();
    }
    ctx.restore();
  },
};
```

Rules for texture modules:

1. Keep `render(env)` synchronous and deterministic: never use `Math.random()` or keep stateful random counters between renders.
2. Handle both modes. In `tile` mode fill the entire rectangle evenly (prefer seamless wrapping for patterns used as CSS backgrounds). In `pebble` mode draw stone marks driven by `field.toneAt` or `field.pebbleToneAt` plus a cast shadow in the material's own language outside `field.pebbleAt`.
3. Use only documented `env.field` properties and `src/lib/` helpers (`prng.js`, `noise.js`, `color.js`, `field.js`). `pebblePath(ctx)` and `shadowPath(ctx)` only trace paths; call `fill`, `stroke` or `clip` yourself.
4. Balance `ctx.save()` / `ctx.restore()` and reset custom line dashes, fonts and composite modes before returning. Render `ImageData` onto an offscreen canvas created with `createOffscreen` from `src/lib/field.js` and composite it with `drawImage` so paper grain and clipping are preserved.

### `env.field` summary

| Property | Behavior |
| --- | --- |
| `toneAt(x, y)` | Combined coverage: `density` in tile mode; lighting inside stone and cast shadow outside in pebble mode |
| `pebbleToneAt(x, y)` | Stone-only lighting tone (`0` outside stone and in tile mode) |
| `pebbleAt(x, y)` | Anti-aliased stone coverage `0..1` (`0` in tile mode) |
| `shadowToneAt(x, y)` | Cast-shadow coverage outside stone (`0` inside stone and in tile mode) |
| `pebblePath(ctx)` / `shadowPath(ctx)` | Trace closed stone or cast-shadow paths on `ctx` |
| `pebblePoints` / `shadowPoints` | Contour vertex arrays (`[x, y]`) |
| `noise` | Seeded `{ noise2(x, y, period, salt), fbm(x, y, octaves, period, salt) }` |
