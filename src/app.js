/* Texture Atelier — Page shell controller
 * Owns index.html / styles.css integration, shared page state, atlas cards,
 * Component Studio bridge, Texture Lab and QA hooks on window.__textureApp.
 */

import { TEXTURES, TEXTURE_MAP, X_ORDER, FAMILIES, getTexture } from './catalog.js';
import { renderMaterial } from './renderer.js';
import { renderSwatchStrip, getMaterialTileURL } from './material-cache.js';
import { createComponentStudio } from './studio.js';

const DEFAULT_PAPER = '#f2f1ed';
const ATLAS_SEED = 1;
const ATLAS_PEBBLE_SIZE = [960, 600];
const ATLAS_SWATCH_SIZE = [640, 280];
const HERO_CANVAS_SIZE = [480, 300];
const HERO_IDS = ['aplat', 'demi-teinte', 'hachures', 'aquarelle'];
const STUDIO_DEBOUNCE_MS = 120;

const PALETTE_PRESETS = {
  mineral: { color: '#2c2b2c', paper: '#f2f1ed', density: 0.5, mix: false },
  riso: { color: '#d54330', paper: '#f5efe4', density: 0.52, mix: true },
  indigo: { color: '#2c4ab9', paper: '#ffffff', density: 0.5, mix: false },
  terracotta: { color: '#b84a2b', paper: '#f4e6d8', density: 0.5, mix: false },
  obsidian: { color: '#19171b', paper: '#e8e6e1', density: 0.6, mix: false },
};

const SURPRISE_CYCLE = [
  'aquarelle',
  'hachures',
  'demi-teinte',
  'mosaique',
  'linogravure',
  'pointillisme',
  'craie',
  'low-poly',
  'gravure',
  'tricot',
  'filaire',
  'papier-decoupe',
  'cel-shading',
  'courbes',
];

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const pad2 = (n) => String(n).padStart(2, '0');
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const FAMILY_LABEL = Object.fromEntries(FAMILIES.map((f) => [f.id, f.label]));

function normalizeHex6(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const v = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) {
    return '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
  }
  return fallback;
}

function hexToRgb(hex) {
  const h = normalizeHex6(hex, '#000000').slice(1);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function relLuminance([r, g, b]) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(hexA, hexB) {
  const a = relLuminance(hexToRgb(hexA));
  const b = relLuminance(hexToRgb(hexB));
  const [hi, lo] = a >= b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

// Keep reference ink color whenever legible on #f2f1ed; deepen light ochres slightly.
function subtitleInkFor(meta) {
  if (contrastRatio(meta.defaultColor, DEFAULT_PAPER) >= 3.0) return meta.defaultColor;
  if (contrastRatio(meta.accentColor, DEFAULT_PAPER) >= 3.2) return meta.accentColor;
  const [r, g, b] = hexToRgb(meta.defaultColor);
  const mix = (v) => Math.round(v * 0.76);
  return `#${[mix(r), mix(g), mix(b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

// ---------------------------------------------------------------------------
// Canonical shared state
// ---------------------------------------------------------------------------
const sharedState = {
  textureId: 'demi-teinte',
  color: getTexture('demi-teinte').defaultColor,
  paper: DEFAULT_PAPER,
  density: 0.5,
  scale: 1,
  seed: 1,
  mix: false,
};

window.__appReady = false;
window.__appStats = {
  initialMs: 0,
  get renderedCards() {
    return document.querySelectorAll('#atlas-grid .atlas-card[data-rendered="true"]').length;
  },
};

// ---------------------------------------------------------------------------
// DOM references (static markup from index.html)
// ---------------------------------------------------------------------------
const gridEl = $('#atlas-grid');
const searchEl = $('#atlas-search');
const filtersEl = $('#atlas-filters');
const orderEl = $('#atlas-order');
const countEl = $('#atlas-count');
const emptyEl = $('#atlas-empty');
const studioEl = $('#component-studio');
const studioSelectEl = $('#studio-texture-select');
const studioMixEl = $('#studio-mix');
const studioColorEl = $('#studio-color');
const labSelectEl = $('#lab-texture-select');
const labColorEl = $('#lab-color');
const labPaperEl = $('#lab-paper');
const labDensityEl = $('#lab-density');
const labScaleEl = $('#lab-scale');
const labSeedEl = $('#lab-seed');
const labPebbleEl = $('#lab-pebble');
const labSwatchEl = $('#lab-swatch');
const atlasSectionEl = $('#atlas');
const studioSectionEl = $('#studio');
const labSectionEl = $('#lab');

// Populate select options: `04 · Demi-teinte · 半色调`
const optionMarkup = TEXTURES.map(
  (t) => `<option value="${t.id}">${pad2(t.number)} · ${t.title} · ${t.zhTitle}</option>`,
).join('');
studioSelectEl.innerHTML = optionMarkup;
labSelectEl.innerHTML = optionMarkup;

// Populate family filter buttons from FAMILIES
filtersEl.innerHTML = FAMILIES.map(
  (f, i) =>
    `<button type="button" class="atlas-filter${i === 0 ? ' is-active' : ''}" data-family="${f.id}" aria-pressed="${i === 0 ? 'true' : 'false'}">${f.label}</button>`,
).join('');

// ---------------------------------------------------------------------------
// Studio mount
// ---------------------------------------------------------------------------
const studio = createComponentStudio(studioEl, { initialState: sharedState });

let studioTimer = null;
function pushStudioImmediate() {
  if (studioTimer !== null) {
    clearTimeout(studioTimer);
    studioTimer = null;
  }
  studio.update({
    textureId: sharedState.textureId,
    color: sharedState.color,
    paper: sharedState.paper,
    density: sharedState.density,
    scale: sharedState.scale,
    seed: sharedState.seed,
    mix: sharedState.mix,
  });
}

function pushStudioDebounced() {
  if (studioTimer !== null) clearTimeout(studioTimer);
  studioTimer = setTimeout(() => {
    studioTimer = null;
    studio.update({ ...sharedState });
  }, STUDIO_DEBOUNCE_MS);
}

// ---------------------------------------------------------------------------
// Lab render (rAF-coalesced on slider input, synchronous on discrete changes)
// ---------------------------------------------------------------------------
let labRafId = null;
let lastLabOptions;

function currentTileOptions() {
  return {
    id: sharedState.textureId,
    color: sharedState.color,
    paper: sharedState.paper,
    density: sharedState.density,
    scale: sharedState.scale,
    seed: sharedState.seed,
  };
}

function buildCssSnippet(tileUrl, state, abbreviated) {
  const bgValue = abbreviated
    ? `"data:image/png;base64,…" /* 预览省略：完整 base64 共 ${tileUrl.length} 字符 */`
    : `"${tileUrl}"`;
  return [
    ':root {',
    `  --mat-color: ${state.color};`,
    `  --mat-paper: ${state.paper};`,
    `  --mat-density: ${Number(state.density).toFixed(2)};`,
    `  --mat-scale: ${Number(state.scale).toFixed(2)};`,
    `  --mat-bg: url(${bgValue});`,
    '}',
    '',
    '.textured-surface {',
    '  background-color: var(--mat-paper);',
    '  background-image: var(--mat-bg);',
    '  background-repeat: repeat;',
    '  background-size: 192px 192px;',
    '  color: var(--mat-color);',
    '}',
  ].join('\n');
}

function updateCssPreviewDom() {
  const tileUrl = getMaterialTileURL(currentTileOptions(), 192, 192);
  $('#lab-css-preview').textContent = buildCssSnippet(tileUrl, sharedState, true);
}

function syncLabMetaDom() {
  const meta = getTexture(sharedState.textureId);
  if (!meta) return;
  $('#lab-number').textContent = pad2(meta.number);
  $('#lab-number').style.color = sharedState.color;
  $('#lab-title').textContent = meta.title;
  $('#lab-zh-title').textContent = meta.zhTitle;
  $('#lab-french-ink').textContent = meta.frenchInk;
  $('#lab-french-ink').style.color = sharedState.color;
  $('#lab-ambiance').textContent = meta.ambiance;
  $('#lab-ideal-for').textContent = meta.idealFor;
  $('#lab-component-hint').textContent = meta.componentHint;
  $('#lab-aplat-hint').hidden = meta.id !== 'aplat';
}

function renderLabNow() {
  if (labRafId !== null) {
    cancelAnimationFrame(labRafId);
    labRafId = null;
  }
  const opts = currentTileOptions();
  if (lastLabOptions && Object.keys(opts).every(key => opts[key] === lastLabOptions[key])) return;
  renderMaterial(labPebbleEl, { ...opts, mode: 'pebble' });
  if (!lastLabOptions || Object.keys(opts).some(key => key !== 'density' && opts[key] !== lastLabOptions[key])) {
    renderSwatchStrip(labSwatchEl, opts);
  }
  lastLabOptions = opts;
  updateCssPreviewDom();
  $('#lab-copy-status').textContent = '';
  $('#lab-download-status').textContent = '';
}

function scheduleLabRender() {
  if (labRafId !== null) return;
  labRafId = requestAnimationFrame(() => {
    labRafId = null;
    renderLabNow();
  });
}

// ---------------------------------------------------------------------------
// Controls sync + state commits
// ---------------------------------------------------------------------------
function syncControlsFromState() {
  studioSelectEl.value = sharedState.textureId;
  labSelectEl.value = sharedState.textureId;
  studioColorEl.value = sharedState.color;
  labColorEl.value = sharedState.color;
  labPaperEl.value = sharedState.paper;
  $('#lab-color-hex').textContent = sharedState.color;
  $('#lab-paper-hex').textContent = sharedState.paper;
  labDensityEl.value = String(sharedState.density);
  $('#lab-density-out').textContent = Number(sharedState.density).toFixed(2);
  labScaleEl.value = String(sharedState.scale);
  $('#lab-scale-out').textContent = Number(sharedState.scale).toFixed(2);
  labSeedEl.value = String(sharedState.seed);
  $('#lab-seed-out').textContent = String(sharedState.seed);
  studioMixEl.checked = Boolean(sharedState.mix);
  studioMixEl.setAttribute('aria-checked', String(Boolean(sharedState.mix)));

  for (const btn of $$('.palette-btn')) {
    const preset = PALETTE_PRESETS[btn.dataset.palette];
    const active = Boolean(
      preset &&
        preset.color.toLowerCase() === sharedState.color &&
        preset.paper.toLowerCase() === sharedState.paper,
    );
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }

  for (const btn of $$('[data-paper-swatch]')) {
    btn.classList.toggle(
      'is-current',
      btn.dataset.paperSwatch.toLowerCase() === sharedState.paper,
    );
  }
  for (const btn of $$('[data-ink-swatch]')) {
    btn.classList.toggle('is-current', btn.dataset.inkSwatch.toLowerCase() === sharedState.color);
  }

  syncLabMetaDom();
}

function applyStatePatch(patch, { studioMode = 'immediate', labMode = 'immediate' } = {}) {
  if (patch.textureId && TEXTURE_MAP[patch.textureId]) sharedState.textureId = patch.textureId;
  if (patch.color !== undefined) sharedState.color = normalizeHex6(patch.color, sharedState.color);
  if (patch.paper !== undefined) sharedState.paper = normalizeHex6(patch.paper, sharedState.paper);
  if (patch.density !== undefined && Number.isFinite(Number(patch.density))) {
    sharedState.density = clamp(Number(patch.density), 0, 1);
  }
  if (patch.scale !== undefined && Number.isFinite(Number(patch.scale))) {
    sharedState.scale = clamp(Number(patch.scale), 0.15, 5);
  }
  if (patch.seed !== undefined && Number.isFinite(Number(patch.seed))) {
    sharedState.seed = Math.trunc(Number(patch.seed));
  }
  if ('mix' in patch) sharedState.mix = Boolean(patch.mix);

  syncControlsFromState();
  if (studioMode === 'immediate') pushStudioImmediate();
  else if (studioMode === 'debounced') pushStudioDebounced();

  if (labMode === 'immediate') renderLabNow();
  else if (labMode === 'raf') scheduleLabRender();
}

function setTexture(id) {
  if (!Object.hasOwn(TEXTURE_MAP, id)) return false;
  const meta = getTexture(id);
  if (!meta) return false;
  applyStatePatch(
    { textureId: meta.id, color: meta.defaultColor },
    { studioMode: 'immediate', labMode: 'immediate' },
  );
  return true;
}

function flashSection(sectionEl) {
  if (!sectionEl) return;
  if (sectionEl._flashTimer) clearTimeout(sectionEl._flashTimer);
  sectionEl.classList.remove('is-flash');
  void sectionEl.offsetWidth;
  sectionEl.classList.add('is-flash');
  sectionEl._flashTimer = setTimeout(() => {
    sectionEl.classList.remove('is-flash');
    sectionEl._flashTimer = null;
  }, 1400);
}

function scrollToSection(sectionEl, flash = false) {
  if (!sectionEl) return;
  sectionEl.scrollIntoView({ behavior: 'auto', block: 'start' });
  if (flash) flashSection(sectionEl);
}

function openLab(id) {
  if (id !== undefined && id !== null && getTexture(id)) setTexture(id);
  scrollToSection(labSectionEl, true);
  return { ...sharedState };
}

function applyPalettePreset(presetId) {
  const preset = PALETTE_PRESETS[presetId];
  if (!preset) return false;
  applyStatePatch(
    { color: preset.color, paper: preset.paper, density: preset.density, mix: preset.mix },
    { studioMode: 'immediate', labMode: 'immediate' },
  );
  return true;
}

// ---------------------------------------------------------------------------
// Hero specimen board (rendered eagerly at startup)
// ---------------------------------------------------------------------------
function buildHeroBoard() {
  const wrap = $('#hero-specimens');
  wrap.innerHTML = '';
  for (const id of HERO_IDS) {
    const meta = TEXTURE_MAP[id];
    const cell = document.createElement('div');
    cell.setAttribute('role', 'listitem');
    cell.style.minWidth = '0';
    cell.innerHTML = `
      <button type="button" class="hero-specimen" data-hero-texture="${id}" aria-label="调参 ${meta.title} ${meta.zhTitle}">
        <canvas width="${HERO_CANVAS_SIZE[0]}" height="${HERO_CANVAS_SIZE[1]}" aria-hidden="true"></canvas>
        <div class="hero-specimen-info">
          <div class="hero-specimen-title">
            <span class="left"><i class="ink-dot" style="background:${meta.defaultColor}" aria-hidden="true"></i>${meta.title}</span>
            <span class="mono-note">${pad2(meta.number)}</span>
          </div>
          <div class="hero-specimen-sub">
            <span>${meta.zhTitle}</span>
            <span style="color:${subtitleInkFor(meta)}">${meta.frenchInk}</span>
          </div>
        </div>
      </button>`;
    wrap.appendChild(cell);
  }

  for (const id of HERO_IDS) {
    const meta = TEXTURE_MAP[id];
    const canvas = $(`canvas`, wrap.querySelector(`[data-hero-texture="${id}"]`));
    renderMaterial(canvas, {
      id: meta.id,
      mode: 'pebble',
      color: meta.defaultColor,
      paper: DEFAULT_PAPER,
      density: meta.defaultDensity,
      scale: meta.defaultScale,
      seed: ATLAS_SEED,
    });
  }

  wrap.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-hero-texture]');
    if (btn) openLab(btn.dataset.heroTexture);
  });
}

// ---------------------------------------------------------------------------
// Atlas cards: DOM built once; filtering/reordering never resets bitmaps
// ---------------------------------------------------------------------------
const cardRecords = new Map(); // id -> { meta, el, pebble, swatch, haystack, rendered }
const lazyQueue = [];
let lazyTimer = null;
let io = null;
let renderAllPromise = null;

function buildAtlasCards() {
  const frag = document.createDocumentFragment();
  for (const meta of TEXTURES) {
    const familyLabel = FAMILY_LABEL[meta.family] || meta.family;
    const inkForText = subtitleInkFor(meta);
    const el = document.createElement('article');
    el.className = 'atlas-card';
    el.dataset.textureId = meta.id;
    el.dataset.number = String(meta.number);
    el.dataset.family = meta.family;
    el.style.setProperty('--card-ink', inkForText);
    el.innerHTML = `
      <div class="card-head">
        <div class="card-head-text">
          <p class="card-kicker">${familyLabel} · N°${pad2(meta.number)}</p>
          <div class="card-title-row">
            <h3 class="card-title" lang="fr">${meta.title}</h3>
            <span class="zh-tag">${meta.zhTitle}</span>
          </div>
          <p class="card-subtitle" lang="fr">${meta.frenchInk}</p>
        </div>
        <span class="card-num" aria-hidden="true">${pad2(meta.number)}</span>
      </div>
      <div class="card-pebble-wrap">
        <canvas class="pebble-canvas" width="${ATLAS_PEBBLE_SIZE[0]}" height="${ATLAS_PEBBLE_SIZE[1]}" role="img" aria-label="${meta.title} · ${meta.zhTitle} 石头肌理"></canvas>
      </div>
      <dl class="card-meta">
        <div title="${meta.ambiance}（${meta.zhAmbiance}）">
          <dt>Ambiance</dt><dd><span lang="fr">${meta.ambiance}</span><small class="meta-zh">${meta.zhAmbiance}</small></dd>
        </div>
        <div title="${meta.idealFor}（${meta.zhUse}）">
          <dt>Idéal pour</dt><dd><span lang="fr">${meta.idealFor}</span><small class="meta-zh">${meta.zhUse}</small></dd>
        </div>
        <div title="${meta.madeWith}（${meta.componentHint}）">
          <dt>Fait avec</dt><dd><span lang="fr">${meta.madeWith}</span></dd>
        </div>
      </dl>
      <canvas class="swatch-canvas" width="${ATLAS_SWATCH_SIZE[0]}" height="${ATLAS_SWATCH_SIZE[1]}" role="img" aria-label="${meta.title} 10% 到 90% 五档油墨密度色带"></canvas>
      <div class="card-footer">
        <span class="card-foot-hint">${meta.zhAmbiance}</span>
        <div class="card-actions">
          <button type="button" class="card-btn" data-action="use-in-studio" aria-label="将 ${meta.title} 用于组件">用于组件</button>
          <button type="button" class="card-btn" data-action="open-lab" aria-label="调参细节 ${meta.title}">调参细节</button>
        </div>
      </div>`;

    const haystack = [
      meta.id,
      meta.title,
      meta.zhTitle,
      meta.frenchInk,
      String(meta.number),
      pad2(meta.number),
      meta.family,
      familyLabel,
      meta.ambiance,
      meta.idealFor,
      meta.madeWith,
      meta.zhAmbiance,
      meta.zhUse,
      meta.componentHint,
      meta.defaultColor,
    ]
      .join(' ')
      .toLowerCase();

    const rec = {
      meta,
      el,
      pebble: $('.pebble-canvas', el),
      swatch: $('.swatch-canvas', el),
      haystack,
      rendered: false,
    };
    cardRecords.set(meta.id, rec);
    frag.appendChild(el);
  }
  gridEl.appendChild(frag);
}

function renderCardSync(rec) {
  if (!rec || (rec.rendered && rec.el.dataset.rendered === 'true')) return;
  const opts = {
    id: rec.meta.id,
    color: rec.meta.defaultColor,
    paper: DEFAULT_PAPER,
    density: rec.meta.defaultDensity,
    scale: rec.meta.defaultScale,
    seed: ATLAS_SEED,
  };
  renderMaterial(rec.pebble, { ...opts, mode: 'pebble' });
  renderSwatchStrip(rec.swatch, opts);
  rec.rendered = true;
  rec.el.dataset.rendered = 'true';
}

function scheduleLazyDrain() {
  if (lazyTimer !== null) return;
  lazyTimer = setTimeout(() => {
    lazyTimer = null;
    while (lazyQueue.length) {
      const id = lazyQueue.shift();
      const rec = cardRecords.get(id);
      if (rec && !rec.rendered) {
        renderCardSync(rec);
        break;
      }
    }
    if (lazyQueue.some((id) => !cardRecords.get(id).rendered)) scheduleLazyDrain();
  }, 12);
}

function enqueueLazyRender(id) {
  const rec = cardRecords.get(id);
  if (!rec || rec.rendered) return;
  if (!lazyQueue.includes(id)) lazyQueue.push(id);
  scheduleLazyDrain();
}

function setupLazyObserver() {
  if (!('IntersectionObserver' in window)) {
    for (const id of cardRecords.keys()) enqueueLazyRender(id);
    renderLabNow();
    return;
  }
  io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          if (entry.target === labSectionEl) renderLabNow();
          else enqueueLazyRender(entry.target.dataset.textureId);
          io.unobserve(entry.target);
        }
      }
    },
    { rootMargin: '600px 0px' },
  );
  for (const rec of cardRecords.values()) {
    if (!rec.rendered) io.observe(rec.el);
  }
  io.observe(labSectionEl);
}

const atlasFilterState = { query: '', family: 'all', order: 'number' };

function applyAtlasView() {
  const tokens = atlasFilterState.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const orderedAll =
    atlasFilterState.order === 'x'
      ? X_ORDER.map((id) => TEXTURE_MAP[id])
      : TEXTURES.slice().sort((a, b) => a.number - b.number);

  let visibleCount = 0;
  orderedAll.forEach((meta, index) => {
    const rec = cardRecords.get(meta.id);
    const familyOk = atlasFilterState.family === 'all' || meta.family === atlasFilterState.family;
    const queryOk = tokens.every((t) => rec.haystack.includes(t));
    const visible = familyOk && queryOk;
    if (visible) visibleCount++;

    // Move existing DOM nodes only; never touch canvas width/height or innerHTML.
    if (gridEl.children[index] !== rec.el) {
      gridEl.insertBefore(rec.el, gridEl.children[index] || null);
    }
    rec.el.hidden = !visible;
  });

  countEl.textContent = `显示 ${visibleCount} / 20`;
  emptyEl.hidden = visibleCount !== 0;

  // Enqueue visible-but-unrendered cards near viewport so newly revealed cards draw promptly.
  for (const meta of orderedAll) {
    const rec = cardRecords.get(meta.id);
    if (rec.el.hidden || rec.rendered) continue;
    const rect = rec.el.getBoundingClientRect();
    if (rect.bottom >= -600 && rect.top <= window.innerHeight + 600) {
      enqueueLazyRender(meta.id);
    }
  }
}

function resetAtlasFilters() {
  atlasFilterState.query = '';
  atlasFilterState.family = 'all';
  searchEl.value = '';
  for (const btn of $$('.atlas-filter')) {
    const active = btn.dataset.family === 'all';
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
  applyAtlasView();
}

function renderAllCards() {
  if (renderAllPromise) return renderAllPromise;
  renderAllPromise = (async () => {
    const pending = Array.from(cardRecords.values()).filter(
      (r) => !r.rendered || r.el.dataset.rendered !== 'true',
    );
    for (let i = 0; i < pending.length; i++) {
      renderCardSync(pending[i]);
      if (i % 4 === 3) await new Promise((r) => setTimeout(r, 0));
    }
    lazyQueue.length = 0;
    for (const rec of cardRecords.values()) {
      if (rec.el.dataset.rendered !== 'true') renderCardSync(rec);
    }
  })().finally(() => {
    renderAllPromise = null;
  });
  return renderAllPromise;
}

// ---------------------------------------------------------------------------
// Clipboard + download
// ---------------------------------------------------------------------------
async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_err) {
    // Clipboard permission denied or unavailable -> fall through to textarea copy.
  }

  let ta = null;
  try {
    ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:-99999px;opacity:0;pointer-events:none;';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    return Boolean(ok);
  } catch (_err) {
    return false;
  } finally {
    if (ta && ta.parentNode) ta.parentNode.removeChild(ta);
  }
}

async function handleCopyCss() {
  const statusEl = $('#lab-copy-status');
  try {
    renderLabNow();
    const tileUrl = getMaterialTileURL(currentTileOptions(), 192, 192);
    const fullSnippet = buildCssSnippet(tileUrl, sharedState, false);
    appApi.lastCssSnippet = fullSnippet;

    const copied = await copyTextToClipboard(fullSnippet);
    if (copied) {
      $('#lab-css-preview').textContent = buildCssSnippet(tileUrl, sharedState, true);
      statusEl.textContent = '已复制可用 CSS（含完整 192×192 材质平铺 data URL）';
      statusEl.dataset.state = 'copied';
    } else {
      // Show full unabbreviated snippet so manual copy always works.
      $('#lab-css-preview').textContent = fullSnippet;
      statusEl.textContent = '浏览器未授予剪贴板权限：完整 CSS 已显示在下方代码框，请全选后按 Ctrl/Cmd+C 复制';
      statusEl.dataset.state = 'manual';
    }
  } catch (err) {
    statusEl.textContent = '复制暂不可用，请从下方代码框手动选择复制';
    statusEl.dataset.state = 'error';
  }
}

function handleDownload() {
  const statusEl = $('#lab-download-status');
  try {
    renderLabNow();
    const filename = `texture-atelier-${sharedState.textureId}-seed${sharedState.seed}.png`;
    const url = labPebbleEl.toDataURL('image/png');
    appApi.lastDownload = filename;

    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 0);

    statusEl.textContent = `已导出 ${filename}`;
    return filename;
  } catch (_err) {
    statusEl.textContent = '导出图片失败，请重试';
    return null;
  }
}

// ---------------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------------
function wireEvents() {
  // Nav surprise button: deterministic cycle -> next texture -> open Lab
  let surpriseCursor = 0;
  $('#surprise-me').addEventListener('click', () => {
    const currentId = sharedState.textureId;
    let nextId = SURPRISE_CYCLE[surpriseCursor % SURPRISE_CYCLE.length];
    for (let i = 0; i < SURPRISE_CYCLE.length; i++) {
      const candidate = SURPRISE_CYCLE[(surpriseCursor + i) % SURPRISE_CYCLE.length];
      if (candidate !== currentId) {
        nextId = candidate;
        surpriseCursor = (surpriseCursor + i + 1) % SURPRISE_CYCLE.length;
        break;
      }
    }
    openLab(nextId);
  });

  // Atlas toolbar
  searchEl.addEventListener('input', () => {
    atlasFilterState.query = searchEl.value;
    applyAtlasView();
  });

  filtersEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.atlas-filter');
    if (!btn) return;
    const family = btn.dataset.family;
    if (!FAMILY_LABEL[family]) return;
    atlasFilterState.family = family;
    for (const b of $$('.atlas-filter', filtersEl)) {
      const active = b.dataset.family === family;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    applyAtlasView();
  });

  orderEl.addEventListener('change', () => {
    atlasFilterState.order = orderEl.value === 'x' ? 'x' : 'number';
    applyAtlasView();
  });

  $('#atlas-compact-toggle').addEventListener('click', (e) => {
    const pressed = e.currentTarget.getAttribute('aria-pressed') !== 'true';
    e.currentTarget.setAttribute('aria-pressed', String(pressed));
    e.currentTarget.textContent = pressed ? '恢复三列' : '宽松双列';
    gridEl.classList.toggle('is-compact', pressed);
  });

  $('#atlas-render-all').addEventListener('click', () => {
    const btn = $('#atlas-render-all');
    btn.disabled = true;
    renderAllCards().finally(() => {
      btn.disabled = false;
      btn.textContent = '全部已渲染 ✓';
      setTimeout(() => {
        btn.textContent = '渲染全部 20 张';
      }, 1800);
    });
  });

  $('#atlas-reset').addEventListener('click', resetAtlasFilters);

  // Atlas card actions (event delegation on existing DOM nodes)
  gridEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const card = btn.closest('[data-texture-id]');
    if (!card) return;
    const id = card.dataset.textureId;
    if (btn.dataset.action === 'use-in-studio') {
      setTexture(id);
      scrollToSection(studioSectionEl, true);
    } else if (btn.dataset.action === 'open-lab') {
      openLab(id);
    }
  });

  // Studio controls
  studioSelectEl.addEventListener('change', () => setTexture(studioSelectEl.value));
  studioMixEl.addEventListener('change', () => {
    applyStatePatch({ mix: studioMixEl.checked }, { studioMode: 'immediate', labMode: 'none' });
  });
  studioColorEl.addEventListener('input', () => {
    applyStatePatch({ color: studioColorEl.value }, { studioMode: 'debounced', labMode: 'raf' });
  });
  studioColorEl.addEventListener('change', () => {
    applyStatePatch({ color: studioColorEl.value }, { studioMode: 'immediate', labMode: 'immediate' });
  });

  $('#palette-presets').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-palette]');
    if (!btn) return;
    applyPalettePreset(btn.dataset.palette);
  });

  // Lab controls
  labSelectEl.addEventListener('change', () => setTexture(labSelectEl.value));

  labColorEl.addEventListener('input', () => {
    applyStatePatch({ color: labColorEl.value }, { studioMode: 'debounced', labMode: 'raf' });
  });
  labColorEl.addEventListener('change', () => {
    applyStatePatch({ color: labColorEl.value }, { studioMode: 'immediate', labMode: 'immediate' });
  });

  labPaperEl.addEventListener('input', () => {
    applyStatePatch({ paper: labPaperEl.value }, { studioMode: 'debounced', labMode: 'raf' });
  });
  labPaperEl.addEventListener('change', () => {
    applyStatePatch({ paper: labPaperEl.value }, { studioMode: 'immediate', labMode: 'immediate' });
  });

  labDensityEl.addEventListener('input', () => {
    applyStatePatch(
      { density: Number(labDensityEl.value) },
      { studioMode: 'debounced', labMode: 'raf' },
    );
  });
  labDensityEl.addEventListener('change', () => {
    applyStatePatch(
      { density: Number(labDensityEl.value) },
      { studioMode: 'immediate', labMode: 'immediate' },
    );
  });

  labScaleEl.addEventListener('input', () => {
    applyStatePatch(
      { scale: Number(labScaleEl.value) },
      { studioMode: 'debounced', labMode: 'raf' },
    );
  });
  labScaleEl.addEventListener('change', () => {
    applyStatePatch(
      { scale: Number(labScaleEl.value) },
      { studioMode: 'immediate', labMode: 'immediate' },
    );
  });

  const handleSeedChange = (immediate) => {
    const raw = labSeedEl.value.trim();
    if (raw === '') return;
    const n = Math.trunc(Number(raw));
    if (!Number.isFinite(n)) return;
    applyStatePatch({ seed: n }, { studioMode: immediate ? 'immediate' : 'debounced', labMode: immediate ? 'immediate' : 'raf' });
  };
  labSeedEl.addEventListener('input', () => handleSeedChange(false));
  labSeedEl.addEventListener('change', () => handleSeedChange(true));

  $('#lab-reseed').addEventListener('click', () => {
    const nextSeed = ((sharedState.seed * 37 + 17) % 9999) + 1;
    applyStatePatch({ seed: nextSeed }, { studioMode: 'immediate', labMode: 'immediate' });
  });

  $('#lab-reset').addEventListener('click', () => {
    const meta = getTexture(sharedState.textureId);
    applyStatePatch(
      {
        color: meta.defaultColor,
        paper: DEFAULT_PAPER,
        density: meta.defaultDensity,
        scale: meta.defaultScale,
        seed: 1,
        mix: false,
      },
      { studioMode: 'immediate', labMode: 'immediate' },
    );
    $('#lab-copy-status').textContent = '';
    $('#lab-download-status').textContent = '';
  });

  $$('[data-paper-swatch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyStatePatch({ paper: btn.dataset.paperSwatch }, { studioMode: 'immediate', labMode: 'immediate' });
    });
  });

  $$('[data-ink-swatch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyStatePatch({ color: btn.dataset.inkSwatch }, { studioMode: 'immediate', labMode: 'immediate' });
    });
  });

  $('#lab-copy-css').addEventListener('click', () => {
    void handleCopyCss();
  });

  $('#lab-download').addEventListener('click', () => {
    handleDownload();
  });
}

// ---------------------------------------------------------------------------
// Public QA / integration API
// ---------------------------------------------------------------------------
const appApi = {
  getState() {
    return { ...sharedState };
  },
  setTexture(id) {
    return setTexture(id);
  },
  renderAllCards() {
    return renderAllCards();
  },
  openLab(id) {
    return openLab(id);
  },
  lastDownload: null,
  lastCssSnippet: '',
};

window.__textureApp = appApi;
window.__renderAllForTest = renderAllCards;

// ---------------------------------------------------------------------------
// Startup: eager studio, hero and visible canvases
// ---------------------------------------------------------------------------
try {
  buildHeroBoard();
  buildAtlasCards();

  for (const rec of cardRecords.values()) {
    const rect = rec.el.getBoundingClientRect();
    if (rect.bottom > 0 && rect.top < innerHeight) renderCardSync(rec);
  }

  setupLazyObserver();
  applyAtlasView();
  syncControlsFromState();
  if (location.hash === '#lab' || labSectionEl.getBoundingClientRect().top < innerHeight) renderLabNow();
  wireEvents();

  window.__appStats.initialMs = Math.round(performance.now());
  window.__appReady = true;
} catch (err) {
  console.error('Texture Atelier startup error:', err);
}
