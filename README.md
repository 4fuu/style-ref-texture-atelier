# Texture Atelier

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)

Twenty procedural print and illustration textures applied to one shared stone, each paired with a 10–90% density strip, plus an interactive component studio and a parameter lab. Plain HTML, CSS and JavaScript using native ES modules and Canvas 2D: no build step, no runtime dependencies, and no external images or fonts.

**[Try Texture Atelier](https://4fuu.github.io/style-ref-texture-atelier/)** · [Style notes](STYLE.md) · [Module API](docs/API.md)

<p align="center">
  <a href="examples/media/demo.mp4"><img src="examples/media/demo.gif" width="640" alt="Browsing the texture cards, applying Aquarelle to the component studio, switching to a curated multi-texture mix and exploring Mosaique in the parameter lab"></a>
</p>

<p align="center">
  <a href="examples/media/demo.mp4"><strong>▶ Full demo (MP4)</strong></a> · 23 seconds · 1280 × 800 · 30 fps · <a href="examples/media/demo-frame.jpg">Key state</a>
</p>

![All twenty procedural textures on the shared stone](examples/media/textures-overview.jpg)

## Three parts

| Section | What it shows |
| --- | --- |
| [Texture atlas](https://4fuu.github.io/style-ref-texture-atelier/#atlas) | Twenty reference-style cards in French and Chinese. Every card draws the same irregular stone and cast shadow with its own texture mechanism, followed by five wavy 10 / 30 / 50 / 70 / 90% density bands. |
| [Component studio](https://4fuu.github.io/style-ref-texture-atelier/#studio) | Seven interactive HTML component families dressed by generated material tiles: buttons, cards and badges, segmented tabs, form controls, alerts and toasts, data and progress, and an editorial poster. Switch one texture across all of them or enable a curated multi-texture mix. |
| [Parameter lab](https://4fuu.github.io/style-ref-texture-atelier/#lab) | Tune ink color, paper color, density, feature scale and random seed with a large 1200 × 750 preview. Download the stone as a PNG or copy a self-contained CSS material snippet. |

![Texture atlas cards with density strips](examples/media/atlas.jpg)

## Interaction

- **Atlas search and filters.** Search French titles, Chinese names, ink names (`cinabre`, `sodalite`), annotations and component suggestions. Filter by the four material families, switch between numeric order `1–20` and the original carousel order, or switch between three-column and wide two-column layouts.
- **Card actions.** **用于组件** applies that card's texture and default ink to the component studio and scrolls to it. **调参细节** opens the same texture in the parameter lab.
- **Studio controls.** Pick any of the 20 textures, toggle **混搭策展** for a curated multi-texture mix (each component labels the texture it uses), or apply one of five palette presets: mineral, riso duotone, indigo on white, warm terracotta and obsidian monochrome.
- **Live component state.** Changing texture, color, density or seed updates material surfaces without rebuilding the DOM, so typed text, open tabs, switches, bookmarks and click counters stay intact. Tabs support arrow-key navigation.
- **Lab export.** Sliders coalesce through `requestAnimationFrame` for smooth dragging. **下载 PNG 大图** saves the current 1200 × 750 stone. **复制 CSS 材质** copies custom properties with an embedded PNG tile data URL; when clipboard permission is denied, the full snippet is displayed in the code box.

![Curated multi-texture mix in the component studio](examples/media/mix.jpg)

![Parameter lab with Aquarelle](examples/media/lab.jpg)

## Run locally

Serve the folder with any static HTTP server. Native ES modules do not load over `file://`.

```bash
python3 -m http.server 8080
# http://localhost:8080/
```

There are no dependencies and no build step. [`.github/workflows/pages.yml`](.github/workflows/pages.yml) syntax-checks every module, assembles `dist/` and publishes it to GitHub Pages on pushes to `main`.

## Use a texture in your own page

```js
import { renderMaterial } from './src/renderer.js';
import { getMaterialTileURL } from './src/material-cache.js';

const stone = document.querySelector('canvas');
renderMaterial(stone, {
  id: 'demi-teinte',
  mode: 'pebble',       // 'pebble' or 'tile'
  color: '#d54330',
  paper: '#f2f1ed',
  density: 0.5,         // 0..1
  scale: 1,             // feature size multiplier
  seed: 1,
});

// Repeatable PNG tile for CSS backgrounds.
document.body.style.backgroundImage = `url("${getMaterialTileURL({
  id: 'hachures', mode: 'tile', color: '#34404e', density: 0.35,
})}")`;
```

To mount the interactive component showcase in your own container:

```html
<link rel="stylesheet" href="./styles-components.css" />
<div id="studio"></div>
<script type="module">
  import { createComponentStudio } from './src/studio.js';
  const studio = createComponentStudio(document.querySelector('#studio'), {
    initialState: { textureId: 'aquarelle', color: '#17848c' },
  });
  // Later: studio.update({ color: '#9b2c2c', density: 0.7 });
</script>
```

See [docs/API.md](docs/API.md) for option ranges, the material registry and how to write a new texture module, and [STYLE.md](STYLE.md) for the shared geometry, lighting zones, palette and construction notes.

## Files

```text
index.html                  Exhibit page: hero, atlas, component studio, parameter lab and footer
styles.css                  Editorial shell, card grid, lab layout and responsive breakpoints
styles-components.css       Scoped styles for the seven component families (.tstudio)
src/app.js                  Shared state, filters, lazy rendering, lab controls and export hooks
src/renderer.js             Material registry and renderMaterial entry point
src/core-render.js          Option validation, paper painting and descriptor dispatch
src/catalog.js              Metadata for all 20 textures and the original carousel order
src/swatch-strip.js         Wavy 10–90% density band renderer with paper label pills
src/material-cache.js       LRU cache for PNG material tile data URLs
src/studio.js               Reusable interactive Component Studio module
src/lib/                    Seeded PRNG, value/fbm noise, color helpers and shared stone field
src/textures/               One standalone procedural Canvas 2D module per texture
docs/API.md                 Public rendering and extension API
STYLE.md                    Geometry, lighting, palette and texture construction notes
examples/media/             Screenshots, 20-texture overview and captured interaction demo
```

<p align="center">
  <img src="examples/media/mobile.jpg" width="300" alt="Mobile layout with a texture card and wavy density strip">
</p>

## Source and license

Visual direction was inspired by [profpicsou's 20 AI texture cards on X](https://x.com/profpicsou/status/2137816387821125990) and the mineral-ink card format. The rendering engine, all 20 texture implementations, component layouts and documentation in this repository are original code; the reference images are not redistributed here. Demo media in `examples/media/` was captured from the running page.

The project uses the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE), `LicenseRef-MITNC-1.0`. Section 2 grants no license or permission to Anthropic, its affiliates or other excluded parties, while independent users retain the rights described in Section 2(c). Third-party names and marks belong to their respective owners.
