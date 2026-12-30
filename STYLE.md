# Texture Atelier style notes

These notes describe how the exhibit is constructed: why twenty very different surfaces still read as one coherent mineral-ink study, and how each texture translates lighting into marks rather than laying a decorative overlay on top of a grey shape.

## What to study

- **One stone, one light source.** Every card shares one irregular silhouette, one cast-shadow fan and one lighting field. A viewer comparing Aplat, Demi-teinte and Hachures is comparing mark-making rules, not different shapes or light directions.
- **Coverage follows tone.** The highlight on the upper-left slope is left mostly bare paper; midtones form a broken diagonal transition; the lower core and steep right face carry dense ink. The cast shadow to the lower right uses the same material language at lower coverage.
- **Density is a physical quantity.** The five bands at the bottom are five real `tile` renders at densities `0.1, 0.3, 0.5, 0.7, 0.9`, not opacity fades of one image. Dots grow in area, hatch families cross, glyphs gain weight and chalk skips fill in.
- **Texture on components is a material, not wallpaper.** Surfaces get real tile backgrounds, while text, form values and controls sit on high-contrast paper plates. Density and scale vary by role so buttons read crisp and posters read expressive.

## Shared stone geometry and lighting

`src/lib/field.js` builds a deterministic scalar field from normalized control points scaled to a 16:10 canvas (`width / height = 1.6`). Silhouette geometry is fixed across all seeds; `seed` changes mottle, grain, stroke jitter and paper tooth, never the outline.

| Feature | Approximate position on a 16:10 canvas | Notes |
| --- | --- | --- |
| Stone bounds | `x 0.10..0.81`, `y 0.145..0.82` | Flatter settled base, sloped irregular upper-left shoulder, uneven ridge, steep right cliff near `x ≈ 0.80` |
| Cast-shadow fan | extends to `[0.942, 0.618]`, base near `y ≈ 0.83` | Separate from stone mask; traced with `field.shadowPath(ctx)` or sampled with `field.shadowToneAt(x, y)` |
| Highlight zone | upper-left above `y ≈ 0.255 + 0.62(x − 0.10)` | Target ink coverage about `0.035..0.12` at default density `0.5` |
| Midtone band | broken diagonal band between highlight and core | Target coverage about `0.25..0.54`, with noise-broken islands |
| Dark core and right face | lower-left core and region right of the sloping cliff line | Target coverage about `0.72..0.95` (core mean ≈ `0.85`, right face ≈ `0.87`) |
| Cast-shadow tone | outside the stone in the fan | `shadowToneAt` about `0.12..0.28`, fading through a soft penumbra |

`field.toneAt(x, y)` returns the combined target coverage inside and outside the stone. In `tile` mode it returns `options.density` everywhere, and `pebbleAt`, `pebbleToneAt` and `shadowToneAt` return `0`. Modules should sample continuous `toneAt` along strokes instead of gating on rectangular boxes around lighting zones, which produces visible straight cut edges.

## Card layout and palette

| Element | Value | Notes |
| --- | --- | --- |
| Card paper | `#f2f1ed` | Warm mineral paper with a subtle cached seeded grain overlay |
| Page backdrop | `#e8e6df` family | Slightly darker than the cards so cards read as sheets of paper |
| Primary text | `#181816` family | Near-black grotesque (`Inter`, Helvetica, system CJK sans) |
| Secondary labels | warm neutral grey | Small labels above French values in three metadata columns |
| Card proportions | 16:10 pebble canvas + metadata row + swatch strip | Large left-aligned title, right-aligned colored index, colored `Encre …` subtitle |
| Swatch strip | five wavy bands, 10% at top to 90% at bottom | Bands painted in ascending order (`b = 0..4`) so each lower band's wavy top edge covers the rectangular overshoot of the band above |

Swatch label pills are drawn after all five bands. Each pill's font size is reduced uniformly for the strip until its height fits the narrowest clear interior span plus at least `6px`, keeping labels inside their band over the pill's own horizontal span.

## Twenty textures and default inks

Default hexes are sampled from the subtitle inks of the mineral-named reference cards. Every module derives tones from `options.color` and `options.paper` so changing the ink remains meaningful (Pointillisme and Mosaique keep small harmonious accent palettes).

| N° | ID | French title / ink | Default hex | Construction |
| --- | --- | --- | --- | --- |
| 1 | `aplat` | Aplat · Encre lapis-lazuli | `#2c4ab9` | Single flat ink fill on the stone, pale 17% ink fan shadow; tile is ink/paper tint at `density` |
| 2 | `trait` | Trait · Encre graphite | `#2c2b2c` | Hand-wobbled graphite contour, angular facet junctions, needle fissures; wavy lines of increasing weight in tiles |
| 3 | `filaire` | Filaire · Encre malachite | `#167d5a` | Delaunay triangles over contour and jittered interior points, three tone-bucketed stroke weights, node dots |
| 4 | `demi-teinte` | Demi-teinte · Encre cinabre | `#d54330` | Round screen dots with area proportional to tone, merging in dark zones, periodic wrapped lattice in tiles |
| 5 | `grain` | Grain · Encre ocre | `#c2841f` | Poisson-thinned pigment particles thresholded by local tone, seamless wrapped particles in tiles |
| 6 | `pixel` | Pixel · Encre azurite | `#2e77bd` | Chunky integer-aligned squares quantized to four ink/paper tones |
| 7 | `dither` | Dither · Encre obsidienne | `#19171b` | Strict binary Bayer 8×8 ordered dithering with no intermediate grey fills |
| 8 | `ascii` | ASCII · Encre serpentine | `#2f6949` | Monospace ramp from `. : -` through `+ c o x` to `0 # 8 @` with tone-anchored glyph selection |
| 9 | `courbes` | Courbes · Encre améthyste | `#6640aa` | Marching-squares isolines on a smooth mound potential, chained and smoothed into contour polylines |
| 10 | `cel-shading` | Cel-shading · Encre rhodochrosite | `#ce4269` | Three paper-mixed ink bands quantized through organic noise-broken thresholds, crisp cast shadow |
| 11 | `hachures` | Hachures · Encre galène | `#34404e` | Four bowed pen families feathering in by tone, double pen contour and diagonal pen fan shadow |
| 12 | `gravure` | Gravure · Encre jaspe | `#99342a` | Variable-width burin ribbons swelling along flow streamlines around a Gaussian mound |
| 13 | `pointillisme` | Pointillisme · Encre opale | `#23868f` | Seven-color batched `Path2D` dot buckets; three anchor buckets track `options.color` |
| 14 | `aquarelle` | Aquarelle · Encre turquoise | `#17848c` | Five translucent glazes, Beer–Lambert optical density LUT, wet-edge pigment rims and paper granulation |
| 15 | `craie` | Craie · Encre sodalite | `#2c3e91` | Anisotropic paper-tooth clumps and diagonal swipe lanes; 16-entry exact `seed:scale` LRU for tooth/streak fields |
| 16 | `linogravure` | Linogravure · Encre grenat | `#821f38` | Ink relief block with negative-space tapered gouge slits cut via `destination-out` |
| 17 | `mosaique` | Mosaïque · Encre jade | `#27835d` | Half-plane-clipped irregular tesserae with paper grout, jade shade buckets and ~10% ochre accents |
| 18 | `low-poly` | Low poly · Encre citrine | `#d59a0a` | Flat-shaded triangulated facets with subdivided dark zones and a faceted cast shadow |
| 19 | `tricot` | Tricot · Encre cornaline | `#cd532b` | V-stitch stockinette geometry in yarn-shade buckets with under-loop shadow and sheen ridge |
| 20 | `papier-decoupe` | Papier découpé · Encre tanzanite | `#4b44b3` | Five nested organic paper sheets with cut-out holes and one whole-layer shadow pass per sheet |

## Component studio rules

- **Three material buckets in single-texture mode.** Hero and card surfaces share an artwork tile (`360 × 220`), buttons and chips share a detail tile (`220 × 140`), and borders and progress tracks share a structure tile (`240 × 120`). Inline `background-size` matches each tile's natural pixel size so patterns render 1:1 without stretching, while reducing cold single-mode updates to eight tile renders instead of twenty.
- **Curated mix keeps palette discipline.** `mix: true` assigns role-appropriate textures from a fixed recipe (for example `low-poly` hero, `demi-teinte` primary button, `hachures` frame, `mosaique` badge and `papier-decoupe` card header) and blends their inks with the active ink and paper so a mix reads like a print edition.
- **Never rebuild component DOM on material updates.** `studio.update()` mutates CSS variables and inline backgrounds on stable nodes. Component-local state and keyboard focus survive material changes.

## Determinism and performance rules

- Never call `Math.random()` inside rendering code. Use `mulberry32`, `makeRng`, `hash2` or `field.noise` seeded from `options.seed`, and instantiate PRNGs fresh per render so output is byte-identical for identical options.
- `renderMaterial` validates options before touching the target canvas; invalid calls throw and leave existing pixels untouched. Targets remain ordinary 2D canvases (`getImageData` and `toDataURL` always work).
- Batch vector marks into `Path2D` or tone/color buckets rather than thousands of individual `stroke()` calls. Write per-pixel `ImageData` to an offscreen canvas and composite with `drawImage` so alpha blending and paper grain work as expected.
- `getMaterialTileURL` caches PNG data URLs in a 160-entry LRU. The atlas lazy-renders offscreen cards with `IntersectionObserver` (`rootMargin: 600px`), moves nodes on filter/sort without repainting, and exposes `renderAllCards()` when every card is needed immediately.

## Common pitfalls

- Drawing swatch bands from dark to light leaves rectangular patch bottoms visible on solid textures like Aplat. Always paint `b = 0` to `4`.
- Calling `pebblePath(ctx)` only traces a path. Always call `fill()`, `stroke()` or `clip()`, and never call it midway through building another path.
- Using `putImageData` directly on the target ignores clip regions. Composite through an offscreen canvas instead.
- Repeating heavy `shadowBlur` per stitch or cut is extremely slow in software Canvas. Blur at most one whole layer at a time, or draw offset translucent silhouettes.
