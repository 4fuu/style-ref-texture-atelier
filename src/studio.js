// Component Studio for Texture Atelier: interactive component families driven by material tiles.
// Pairs with styles-components.css.

import { getMaterialTileURL } from './material-cache.js';
import { getTexture, TEXTURE_MAP } from './catalog.js';
import {
  isHexColor,
  luminance,
  mixRgb,
  normalizeHex,
  parseHex,
  readableTextOn,
  rgbCss,
} from './lib/color.js';

const DEFAULT_PAPER = '#f2f1ed';
const DEFAULT_TEXTURE_ID = 'demi-teinte';
const TOAST_DURATION_MS = 4500;

// Curated multi-texture recipe. Each role picks an idiomatic texture and an ink strategy
// harmonized with the current ink/paper so the mix reads like a designed print edition.
const ROLE_SPECS = {
  hero:        { mixId: 'low-poly',       ink: 'current', dMul: 1.0,  sMul: 1.12, seedOff: 0,  w: 560, h: 320 },
  heroInset:   { mixId: 'courbes',        ink: 'blend',   dMul: 0.86, sMul: 0.9,  seedOff: 11, w: 200, h: 200 },
  primary:     { mixId: 'demi-teinte',    ink: 'current', dMul: 0.94, sMul: 0.82, seedOff: 3,  w: 280, h: 120 },
  frame:       { mixId: 'hachures',       ink: 'inkMix',  dMul: 1.0,  sMul: 0.6,  seedOff: 5,  w: 160, h: 160 },
  cardHeader:  { mixId: 'papier-decoupe', ink: 'blend',   dMul: 0.96, sMul: 1.04, seedOff: 4,  w: 480, h: 280 },
  cardBand:    { mixId: 'grain',          ink: 'accent',  dMul: 0.72, sMul: 0.8,  seedOff: 8,  w: 360, h: 64  },
  chip:        { mixId: 'pixel',          ink: 'accent',  dMul: 0.78, sMul: 0.62, seedOff: 9,  w: 160, h: 80  },
  badge:       { mixId: 'mosaique',       ink: 'blend',   dMul: 0.76, sMul: 0.58, seedOff: 12, w: 140, h: 80  },
  tabs:        { mixId: 'gravure',        ink: 'blend',   dMul: 0.72, sMul: 0.72, seedOff: 6,  w: 200, h: 72  },
  input:       { mixId: 'hachures',       ink: 'inkMix',  dMul: 1.0,  sMul: 0.6,  seedOff: 5,  w: 160, h: 160 },
  switchTrack: { mixId: 'mosaique',       ink: 'current', dMul: 0.68, sMul: 0.48, seedOff: 14, w: 120, h: 64  },
  alert:       { mixId: 'grain',          ink: 'accent',  dMul: 0.78, sMul: 0.9,  seedOff: 16, w: 240, h: 96  },
  progress1:   { mixId: 'demi-teinte',    ink: 'current', dMul: 0.95, sMul: 0.55, seedOff: 18, w: 360, h: 48  },
  progress2:   { mixId: 'hachures',       ink: 'inkMix',  dMul: 1.0,  sMul: 0.5,  seedOff: 19, w: 360, h: 48  },
  progress3:   { mixId: 'linogravure',    ink: 'blend',   dMul: 0.85, sMul: 0.6,  seedOff: 20, w: 360, h: 48  },
};

const artwork = { role: 'hero', w: 360, h: 220, dMul: 1, sMul: 1 };
const detail = { role: 'primary', w: 220, h: 140, dMul: 0.8, sMul: 0.75 };
const structure = { role: 'frame', w: 240, h: 120, dMul: 0.95, sMul: 0.6 };
const SINGLE_SPECS = {
  hero: artwork, heroInset: detail, cardHeader: artwork, cardBand: artwork,
  primary: detail, chip: detail, badge: detail, tabs: detail, switchTrack: detail,
  frame: structure, input: structure, alert: structure,
  progress1: structure, progress2: structure, progress3: structure,
};

// Four representative roles surfaced as texture chips in the poster banner.
const HERO_CHIP_ROLES = ['hero', 'primary', 'cardHeader', 'badge'];
// Five roles for the material strip in mix mode (10%..90% coverage steps in single mode).
const STRIP_MIX_ROLES = ['hero', 'frame', 'primary', 'cardHeader', 'badge'];
const BAND_DENSITIES = [0.1, 0.3, 0.5, 0.7, 0.9];
const PROGRESS_BASES = [32, 68, 90];

let instanceCounter = 0;

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function textureLabel(id, compact = false) {
  const meta = getTexture(id);
  if (!meta) return String(id);
  if (compact) return `${pad2(meta.number)} · ${meta.title}`;
  return `N°${pad2(meta.number)} ${meta.title} · ${meta.zhTitle}`;
}

function toHex(rgb) {
  return (
    '#' +
    rgb
      .map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0'))
      .join('')
  );
}

function resolveInkColor(strategy, mixId, state, colorRgb, paperRgb) {
  const meta = getTexture(mixId);
  const defaultInk = parseHex(meta ? meta.defaultColor : state.color, [40, 40, 40]);
  switch (strategy) {
    case 'blend':
      return toHex(mixRgb(colorRgb, defaultInk, 0.5));
    case 'accent':
      return toHex(mixRgb(colorRgb, defaultInk, 0.62));
    case 'inkMix': {
      const neutral = mixRgb(colorRgb, [34, 32, 30], 0.68);
      // If paper is very dark, keep structural line ink lighter so frames stay visible.
      return luminance(paperRgb) <= 0.36
        ? toHex(mixRgb(neutral, [235, 230, 220], 0.62))
        : toHex(neutral);
    }
    case 'current':
    default:
      return normalizeHex(state.color, '#d54330');
  }
}

// Deterministic SVG fallback data URI if an individual texture module fails mid-edit.
// Still produces a valid background-image url that responds to color/paper/density/seed.
function fallbackTileURL(texId, color, paper, density, scale, seed, w, h) {
  let hsh = 2166136261;
  const key = `${texId}|${color}|${paper}|${density}|${scale}|${seed}|${w}|${h}`;
  for (let i = 0; i < key.length; i++) {
    hsh ^= key.charCodeAt(i);
    hsh = Math.imul(hsh, 16777619) >>> 0;
  }
  const next = () => {
    hsh = (Math.imul(hsh, 1664525) + 1013904223) >>> 0;
    return hsh / 4294967296;
  };
  const r = Math.max(2, Math.round(4 * clamp(scale, 0.2, 4)));
  let marks = '';
  const count = Math.round(14 + density * 46);
  for (let i = 0; i < count; i++) {
    const cx = Math.round(next() * w);
    const cy = Math.round(next() * h);
    marks += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" fill-opacity="0.78"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="${paper}"/>${marks}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Create and mount the interactive Component Studio inside `container`.
 * @param {HTMLElement} container
 * @param {{ initialState?: Partial<object> }} options
 */
export function createComponentStudio(container, options = {}) {
  if (!container || typeof container.appendChild !== 'function') {
    throw new TypeError('createComponentStudio requires a DOM container element');
  }

  const initial = (options && options.initialState) || {};
  const initialTextureId =
    typeof initial.textureId === 'string' && TEXTURE_MAP[initial.textureId]
      ? initial.textureId
      : typeof initial.textureId === 'string' && initial.textureId
        ? initial.textureId
        : DEFAULT_TEXTURE_ID;
  const initialMeta = getTexture(initialTextureId);

  const state = {
    textureId: initialTextureId,
    color: normalizeHex(
      isHexColor(initial.color) ? initial.color : initialMeta ? initialMeta.defaultColor : '#d54330',
      '#d54330',
    ),
    paper: normalizeHex(isHexColor(initial.paper) ? initial.paper : DEFAULT_PAPER, DEFAULT_PAPER),
    density: clamp(Number.isFinite(Number(initial.density)) ? Number(initial.density) : 0.5, 0, 1),
    scale: clamp(Number.isFinite(Number(initial.scale)) ? Number(initial.scale) : 1, 0.15, 5),
    seed: Math.trunc(Number.isFinite(Number(initial.seed)) ? Number(initial.seed) : 1),
    mix: Boolean(initial.mix),
  };

  // Local interactive state — never touched by update(partial).
  const local = {
    clicks: 0,
    bookmarked: false,
    detailsOpen: false,
    activeTab: 0,
    switchOn: false,
    chipA: false,
    chipB: false,
    alertOpen: true,
    toastOpen: false,
  };

  const uid = `tstudio-${++instanceCounter}`;
  let destroyed = false;
  let toastTimer = null;

  const root = document.createElement('div');
  root.className = 'tstudio';
  root.setAttribute('data-tstudio', '');
  root.setAttribute('data-active-texture', state.textureId);
  root.setAttribute('data-mix', String(state.mix));

  const tabs = [
    { label: '肌理概览', fr: 'Matière' },
    { label: '印刷参数', fr: 'Réglages' },
    { label: '应用手记', fr: 'Notes' },
  ];
  const tabButtonsHtml = tabs
    .map(
      (t, i) => `
        <button type="button" role="tab" class="ts-tab" id="${uid}-tab-${i}"
          aria-controls="${uid}-panel-${i}" aria-selected="${i === 0 ? 'true' : 'false'}"
          tabindex="${i === 0 ? '0' : '-1'}" data-tab-index="${i}">
          <span class="ts-tab-plate"><span class="ts-tab-fr">${t.fr}</span>${t.label}</span>
        </button>`,
    )
    .join('');

  root.innerHTML = `
    <div class="ts-matbar">
      <div class="ts-matbar-left">
        <span class="ts-eyebrow">Studio de composants · 组件工坊</span>
        <span class="ts-matbar-chip">
          <span class="ts-matbar-swatch" data-surface="chip" aria-hidden="true"></span>
          <span data-studio-current-label>${textureLabel(state.textureId)}</span>
        </span>
      </div>
      <div class="ts-matbar-right">
        <span class="ts-readout" data-studio-readout></span>
        <span class="ts-mode-pill" data-studio-mode></span>
      </div>
    </div>

    <div class="ts-grid">
      <!-- 7. Affiche / 材质海报横幅 -->
      <section class="ts-panel ts-poster" data-family="poster" aria-labelledby="${uid}-poster-heading">
        <div class="ts-hero-art" data-surface="hero">
          <div class="ts-hero-band" data-surface="cardBand" aria-hidden="true"></div>
          <div class="ts-hero-plate ts-hero-art-caption">
            <span class="ts-mono">PLANCHE</span>
            <span data-tex-label="hero">${textureLabel(state.textureId)}</span>
          </div>
          <figure class="ts-hero-inset">
            <div class="ts-hero-inset-img" data-surface="heroInset" aria-hidden="true"></div>
            <figcaption><span class="ts-mono">ÉCH.</span> <span data-tex-label="heroInset" data-compact="1">${textureLabel(state.textureId, true)}</span></figcaption>
          </figure>
        </div>
        <div class="ts-hero-copy">
          <div>
            <p class="ts-eyebrow">Texture Atelier — Affiche éditoriale</p>
            <h3 class="ts-hero-title" id="${uid}-poster-heading">Matière<br>en situation</h3>
            <p class="ts-hero-sub">材质在场，纸上有声。</p>
            <p class="ts-hero-desc">一张纸面承载七种界面角色：网点成为按钮，剪纸化作卡面，刻线收拢边界。文字退到纸签上，肌理走到台前。</p>
          </div>
          <div class="ts-hero-actions">
            <div class="ts-cta-row">
              <button type="button" class="ts-btn ts-btn-accent" data-action="cta-tabs">
                查看印刷参数 <span class="ts-arrow" aria-hidden="true">→</span>
              </button>
              <button type="button" class="ts-btn ts-btn-outline" data-action="cta-toast">
                签发材质通知
              </button>
            </div>
            <div class="ts-palette-chips" aria-label="当前色板材质标签">
              ${HERO_CHIP_ROLES.map(
                (role, i) => `
                  <div class="ts-palette-chip" data-chip-slot="${i}">
                    <span class="ts-palette-swatch" data-surface="${role}" aria-hidden="true"></span>
                    <span class="ts-palette-text">
                      <span class="ts-palette-name" data-tex-label="${role}" data-compact="1">${textureLabel(state.textureId, true)}</span>
                      <span class="ts-palette-hex" data-chip-ink="${role}">${state.color}</span>
                    </span>
                  </div>`,
              ).join('')}
            </div>
          </div>
        </div>
      </section>

      <!-- 2. Carte d’atelier / 纹理卡片 -->
      <section class="ts-panel ts-card-panel" data-family="card" aria-label="Carte d’atelier 纹理卡片">
        <article class="ts-card">
          <div class="ts-card-band" data-surface="cardBand" aria-hidden="true"></div>
          <div class="ts-card-art" data-surface="cardHeader">
            <div class="ts-card-badge">
              <span class="ts-badge-accent" data-surface="badge" aria-hidden="true"></span>
              <span>Édition · 纸样特辑</span>
            </div>
            <div class="ts-card-art-caption">
              <span class="ts-mono">MATÉRIAU</span>
              <span data-tex-label="cardHeader">${textureLabel(state.textureId)}</span>
            </div>
          </div>
          <div class="ts-card-body">
            <div class="ts-card-topline">
              <span class="ts-eyebrow">01 · Carte d’atelier / 纹理卡片</span>
              <button type="button" class="ts-bookmark" data-action="bookmark" aria-pressed="false" aria-label="收藏这张纹理卡片">
                <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" focusable="false"><path d="M4 2.2h8v11.6l-4-2.8-4 2.8V2.2z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>
                <span data-bookmark-label>收藏</span>
              </button>
            </div>
            <h4 class="ts-card-title">纸上秩序与偶然</h4>
            <p class="ts-card-subtitle">Ordre &amp; accident sur papier</p>
            <p class="ts-card-text">以天然纸纤维为底，将印刷网点、剪纸层影与手工颗粒叠合进同一界面。远看是安静的封面，近看每一道痕迹都有呼吸。</p>
            <div class="ts-card-details" id="${uid}-card-details" hidden>
              <dl class="ts-spec-list">
                <div><dt>触感关键词</dt><dd data-tex-label="badge">${textureLabel(state.textureId)}</dd></div>
                <div><dt>纸面规格</dt><dd>180 g/m² · 温感棉浆纸</dd></div>
                <div><dt>印制方式</dt><dd>双色丝网 + 手工压痕</dd></div>
              </dl>
              <div class="ts-details-swatch" data-surface="chip" aria-hidden="true"></div>
            </div>
            <div class="ts-card-footer">
              <button type="button" class="ts-btn ts-btn-small ts-btn-outline" data-action="toggle-details"
                aria-expanded="false" aria-controls="${uid}-card-details">
                <span data-details-label>展开详情</span><span class="ts-plus" aria-hidden="true">+</span>
              </button>
              <span class="ts-mini-tag"><span data-tex-label="cardPanel" data-compact="1">${textureLabel(state.textureId, true)}</span></span>
            </div>
          </div>
        </article>
      </section>

      <!-- 1. Actions / 按钮与操作 -->
      <section class="ts-panel" data-family="actions" aria-labelledby="${uid}-actions-title">
        <header class="ts-panel-head">
          <div class="ts-panel-heading">
            <span class="ts-index">02</span>
            <h4 class="ts-panel-title" id="${uid}-actions-title">Actions <span>按钮与操作</span></h4>
          </div>
          <span class="ts-tex-tag" data-tex-label="actions">${textureLabel(state.textureId)}</span>
        </header>
        <div class="ts-actions-stage">
          <div class="ts-actions-row">
            <button type="button" class="ts-btn-primary" data-action="primary-click" data-surface="primary">
              <span class="ts-btn-plate">立即压印 <span class="ts-arrow" aria-hidden="true">↗</span></span>
            </button>
            <button type="button" class="ts-btn-secondary" data-action="secondary-click" data-surface="frame">
              <span class="ts-btn-paper">描边样张 · 二次确认</span>
            </button>
          </div>
          <div class="ts-chip-row">
            <button type="button" class="ts-chip" data-action="chip-a" aria-pressed="false">
              <span class="ts-chip-swatch" data-surface="chip" aria-hidden="true"></span>
              <span>精印网点版</span>
            </button>
            <button type="button" class="ts-chip" data-action="chip-b" aria-pressed="false">
              <span class="ts-chip-dot" aria-hidden="true"></span>
              <span>厚纸压痕</span>
            </button>
            <span class="ts-chip-note">按钮表面：<span data-tex-label="primary" data-compact="1">${textureLabel(state.textureId, true)}</span></span>
          </div>
          <div class="ts-counter-bar">
            <div class="ts-counter-num"><strong data-click-count>0</strong><span>次有效压印</span></div>
            <p class="ts-status-line" data-action-status aria-live="polite">准备就绪 · 点击主按钮开始压印</p>
          </div>
        </div>
      </section>

      <!-- 5. Feedback / 状态与提示 -->
      <section class="ts-panel" data-family="feedback" aria-labelledby="${uid}-feedback-title">
        <header class="ts-panel-head">
          <div class="ts-panel-heading">
            <span class="ts-index">03</span>
            <h4 class="ts-panel-title" id="${uid}-feedback-title">Feedback <span>状态与提示</span></h4>
          </div>
          <span class="ts-tex-tag" data-tex-label="alert" data-compact="1">${textureLabel(state.textureId, true)}</span>
        </header>
        <div class="ts-feedback-body">
          <div class="ts-alert" data-alert-box role="status">
            <div class="ts-alert-accent" data-surface="alert" aria-hidden="true"></div>
            <div class="ts-alert-content">
              <div class="ts-alert-title">印版已就绪 · Prêt à imprimer</div>
              <p class="ts-alert-text">当前纸面与油墨配比已载入所有组件。提示条表面使用了颗粒肌理，可随时收起。</p>
            </div>
            <button type="button" class="ts-icon-btn" data-action="dismiss-alert" aria-label="关闭提示条">
              <svg viewBox="0 0 14 14" width="12" height="12" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
            </button>
          </div>
          <div class="ts-feedback-actions">
            <button type="button" class="ts-btn ts-btn-ink" data-action="open-toast">发送 Toast 通知</button>
            <button type="button" class="ts-btn ts-btn-outline ts-btn-small" data-action="restore-alert">恢复提示条</button>
            <span class="ts-inline-tex">提示肌理 · <span data-tex-label="feedback" data-compact="1">${textureLabel(state.textureId, true)}</span></span>
          </div>
          <p class="ts-feedback-status" data-feedback-status aria-live="polite">状态正常 · 尚无新通知</p>
        </div>
      </section>

      <!-- 3. Navigation / 分段标签页 -->
      <section class="ts-panel" data-family="tabs" aria-labelledby="${uid}-tabs-title">
        <header class="ts-panel-head">
          <div class="ts-panel-heading">
            <span class="ts-index">04</span>
            <h4 class="ts-panel-title" id="${uid}-tabs-title">Navigation <span>分段标签页</span></h4>
          </div>
          <span class="ts-tex-tag" data-tex-label="tabs" data-compact="1">${textureLabel(state.textureId, true)}</span>
        </header>
        <div class="ts-tablist" role="tablist" aria-label="工作室分段视图">
          ${tabButtonsHtml}
        </div>
        <div class="ts-tabpanels">
          <div class="ts-tabpanel" role="tabpanel" id="${uid}-panel-0" aria-labelledby="${uid}-tab-0" data-tab-panel="0">
            <div class="ts-panel-swatch" data-surface="cardBand" aria-hidden="true"></div>
            <p class="ts-body-copy">当前所有组件共享同一套纸面与油墨语言。将指针停在按钮或标签上，观察纸签下方的纹理层次与焦点框变化。</p>
            <div class="ts-pill-row">
              <span class="ts-quiet-pill">纸面 <b data-param-paper>${state.paper}</b></span>
              <span class="ts-quiet-pill">主墨 <b data-param-color>${state.color}</b></span>
            </div>
          </div>
          <div class="ts-tabpanel" role="tabpanel" id="${uid}-panel-1" aria-labelledby="${uid}-tab-1" data-tab-panel="1" hidden>
            <dl class="ts-param-grid">
              <div><dt>当前材质</dt><dd data-tex-label="params">${textureLabel(state.textureId)}</dd></div>
              <div><dt>油墨色 color</dt><dd class="ts-mono" data-param-color>${state.color}</dd></div>
              <div><dt>纸张色 paper</dt><dd class="ts-mono" data-param-paper>${state.paper}</dd></div>
              <div><dt>密度 density</dt><dd class="ts-mono" data-param-density>${state.density.toFixed(2)}</dd></div>
              <div><dt>尺度 scale</dt><dd class="ts-mono" data-param-scale>${state.scale.toFixed(2)}</dd></div>
              <div><dt>随机种子 seed</dt><dd class="ts-mono" data-param-seed>${state.seed}</dd></div>
            </dl>
          </div>
          <div class="ts-tabpanel" role="tabpanel" id="${uid}-panel-2" aria-labelledby="${uid}-tab-2" data-tab-panel="2" hidden>
            <p class="ts-body-copy">高密度网点适合小面积主按钮；排线与颗粒用于边框和长条时建议降低尺度，让纹理在小表面上依然清晰。</p>
            <ul class="ts-recipe-list" data-mix-recipe></ul>
          </div>
        </div>
      </section>

      <!-- 4. Formulaire / 表单控件 -->
      <section class="ts-panel" data-family="form" aria-labelledby="${uid}-form-title">
        <header class="ts-panel-head">
          <div class="ts-panel-heading">
            <span class="ts-index">05</span>
            <h4 class="ts-panel-title" id="${uid}-form-title">Formulaire <span>表单控件</span></h4>
          </div>
          <span class="ts-tex-tag" data-tex-label="input" data-compact="1">${textureLabel(state.textureId, true)}</span>
        </header>
        <div class="ts-form-body">
          <div class="ts-field">
            <label class="ts-label" for="${uid}-input">纸张题名 <span>Intitulé</span></label>
            <div class="ts-input-frame" data-surface="input">
              <input class="ts-input" id="${uid}-input" type="text" value="山间晨雾" maxlength="40" placeholder="为这张纸命名…" autocomplete="off">
            </div>
          </div>
          <div class="ts-field-split">
            <div class="ts-field ts-switch-field">
              <span class="ts-label" id="${uid}-switch-label">专色油墨锁定</span>
              <div class="ts-switch-line">
                <button type="button" class="ts-switch" role="switch" aria-checked="false"
                  aria-labelledby="${uid}-switch-label" data-action="switch-toggle">
                  <span class="ts-switch-track" data-surface="switchTrack"><span class="ts-switch-thumb"></span></span>
                </button>
                <span class="ts-switch-state" data-switch-state>未锁定</span>
              </div>
            </div>
            <div class="ts-field">
              <label class="ts-label" for="${uid}-range">油墨压力 <output for="${uid}-range" data-range-out>64</output></label>
              <input class="ts-range" id="${uid}-range" type="range" min="0" max="100" value="64">
            </div>
          </div>
          <div class="ts-summary-card">
            <div class="ts-summary-accent" data-surface="badge" aria-hidden="true"></div>
            <div>
              <div class="ts-summary-title">实时印张摘要 · Récapitulatif</div>
              <p class="ts-summary-text" data-form-summary aria-live="polite"></p>
            </div>
          </div>
        </div>
      </section>

      <!-- 6. Data & progress / 数据与进度 -->
      <section class="ts-panel ts-data-panel" data-family="data" aria-labelledby="${uid}-data-title">
        <header class="ts-panel-head">
          <div class="ts-panel-heading">
            <span class="ts-index">06</span>
            <h4 class="ts-panel-title" id="${uid}-data-title">Data &amp; progress <span>数据与进度</span></h4>
          </div>
          <span class="ts-tex-tag" data-tex-label="data" data-compact="1">${textureLabel(state.textureId, true)}</span>
        </header>
        <div class="ts-data-grid">
          <div class="ts-metrics-col">
            <div class="ts-metrics">
              <div class="ts-metric"><span class="ts-metric-label">工艺肌理库</span><strong class="ts-metric-value">20</strong><span class="ts-metric-unit">种材质工艺</span></div>
              <div class="ts-metric"><span class="ts-metric-label">当前油墨密度</span><strong class="ts-metric-value"><span data-metric-density>${Math.round(state.density * 100)}</span>%</strong><span class="ts-metric-unit">实时同步</span></div>
              <div class="ts-metric"><span class="ts-metric-label">累计压印</span><strong class="ts-metric-value" data-metric-clicks>0</strong><span class="ts-metric-unit">次交互记录</span></div>
            </div>
            <div class="ts-material-strip-wrap">
              <div class="ts-subhead">覆盖率阶梯 <span>Échelle d’encrage</span></div>
              <div class="ts-material-strip">
                ${BAND_DENSITIES.map(
                  (d, i) => `
                    <div class="ts-band-swatch" data-band-index="${i}">
                      <span class="ts-band-label">${Math.round(d * 100)} %</span>
                    </div>`,
                ).join('')}
              </div>
            </div>
          </div>
          <div class="ts-progress-col">
            ${[
              { title: '网点显影', fr: 'Demi-teinte' },
              { title: '排线叠印', fr: 'Hachures' },
              { title: '纸浆压合', fr: 'Presse' },
            ]
              .map(
                (p, i) => `
                  <div class="ts-progress-item">
                    <div class="ts-progress-top">
                      <span class="ts-progress-name">${p.title} <em data-progress-tex="${i}">${p.fr}</em></span>
                      <span class="ts-progress-pct" data-progress-label="${i}">${PROGRESS_BASES[i]}%</span>
                    </div>
                    <div class="ts-progress-track" role="progressbar" aria-label="${p.title}进度" aria-valuemin="0" aria-valuemax="100"
                      aria-valuenow="${PROGRESS_BASES[i]}" data-progress-track="${i}">
                      <div class="ts-progress-fill" data-surface="progress${i + 1}" data-progress-fill="${i}" style="width:${PROGRESS_BASES[i]}%"></div>
                    </div>
                    <div class="ts-progress-sub">肌理 · <span data-tex-label="progress${i + 1}" data-compact="1">${textureLabel(state.textureId, true)}</span></div>
                  </div>`,
              )
              .join('')}
          </div>
        </div>
      </section>
    </div>

    <div class="ts-toast" role="status" hidden data-toast>
      <div class="ts-toast-accent" data-surface="alert" aria-hidden="true"></div>
      <div class="ts-toast-body">
        <div class="ts-toast-title">Atelier · 印务通知</div>
        <p class="ts-toast-msg" data-toast-msg></p>
      </div>
      <button type="button" class="ts-icon-btn" data-action="close-toast" aria-label="关闭通知">
        <svg viewBox="0 0 14 14" width="12" height="12" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
      </button>
    </div>
  `;

  container.appendChild(root);

  const $ = (sel) => root.querySelector(sel);
  const $$ = (sel) => Array.from(root.querySelectorAll(sel));

  const tabBtns = $$('.ts-tab');
  const tabPanels = $$('[data-tab-panel]');
  const tabListEl = $('.ts-tablist');
  const tabsPanelEl = $('[data-family="tabs"]');
  const inputEl = $('.ts-input');
  const rangeEl = $('.ts-range');
  const rangeOutEl = $('[data-range-out]');
  const switchBtn = $('[data-action="switch-toggle"]');
  const alertBox = $('[data-alert-box]');
  const toastEl = $('[data-toast]');
  const toastMsgEl = $('[data-toast-msg]');
  const actionStatusEl = $('[data-action-status]');
  const feedbackStatusEl = $('[data-feedback-status]');
  const detailsBtn = $('[data-action="toggle-details"]');
  const detailsPanel = $(`#${uid}-card-details`);
  const bookmarkBtn = $('[data-action="bookmark"]');
  const chipABtn = $('[data-action="chip-a"]');
  const chipBBtn = $('[data-action="chip-b"]');

  const LABEL_ROLE_MAP = {
    actions: 'primary',
    feedback: 'alert',
    cardPanel: 'cardHeader',
    data: 'progress1',
  };

  const RECIPE_ROWS = [
    ['海报主视觉', 'hero'],
    ['海报内嵌色票', 'heroInset'],
    ['主按钮表面', 'primary'],
    ['卡片插画区', 'cardHeader'],
    ['卡片装饰带 / 提示条', 'cardBand'],
    ['标签芯片', 'chip'],
    ['纸样徽章', 'badge'],
    ['激活标签页', 'tabs'],
    ['输入框肌理框', 'input'],
    ['开关轨道', 'switchTrack'],
    ['进度条组', 'progress1'],
  ];

  function prefersReducedMotion() {
    return Boolean(
      typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    );
  }

  function resolveRole(role) {
    const spec = state.mix ? ROLE_SPECS[role] : SINGLE_SPECS[role];
    const colorRgb = parseHex(state.color, [40, 40, 40]);
    const paperRgb = parseHex(state.paper, [242, 241, 237]);
    const texId = state.mix ? spec.mixId : state.textureId;
    const color = state.mix ? resolveInkColor(spec.ink, spec.mixId, state, colorRgb, paperRgb) : state.color;
    return {
      texId,
      color,
      paper: state.paper,
      density: Number(clamp(state.density * spec.dMul, 0.04, 0.97).toFixed(3)),
      scale: Number(clamp(state.scale * spec.sMul, 0.15, 5).toFixed(3)),
      seed: Math.trunc(state.seed + (state.mix ? spec.seedOff : 0)),
      w: spec.w,
      h: spec.h,
    };
  }

  function roleForLabel(key) {
    if (key === 'params') return state.mix ? 'hero' : null;
    return LABEL_ROLE_MAP[key] || key;
  }

  // Applies paper-derived tokens + material tiles onto existing stable nodes only.
  function applyMaterials() {
    if (destroyed) return;

    const paperRgb = parseHex(state.paper, [242, 241, 237]);
    const colorRgb = parseHex(state.color, [212, 67, 48]);
    const fg = readableTextOn(paperRgb);
    const isDarkPaper = fg !== '#171715';
    const fgRgb = parseHex(fg, [23, 23, 21]);
    const plate = isDarkPaper
      ? mixRgb(paperRgb, [252, 250, 244], 0.93)
      : mixRgb(paperRgb, [253, 252, 249], 0.74);
    const surface = isDarkPaper
      ? mixRgb(paperRgb, [255, 255, 255], 0.09)
      : mixRgb(paperRgb, [255, 255, 255], 0.5);
    const surface2 = isDarkPaper
      ? mixRgb(paperRgb, [255, 255, 255], 0.05)
      : mixRgb(paperRgb, [28, 24, 18], 0.035);

    const setVar = (name, value) => root.style.setProperty(name, value);
    setVar('--mat-paper', state.paper);
    setVar('--studio-bg', state.paper);
    setVar('--studio-fg', fg);
    setVar('--studio-surface', toHex(surface));
    setVar('--studio-surface-2', toHex(surface2));
    setVar('--studio-plate', toHex(plate));
    setVar('--plate-fg', readableTextOn(plate));
    setVar('--studio-line', rgbCss(fgRgb, 0.16));
    setVar('--studio-line-strong', rgbCss(fgRgb, 0.34));
    setVar('--studio-muted', rgbCss(fgRgb, 0.68));
    setVar('--studio-accent', state.color);
    setVar('--studio-accent-soft', toHex(mixRgb(colorRgb, paperRgb, 0.82)));
    setVar('--studio-on-accent', readableTextOn(colorRgb));
    root.style.colorScheme = isDarkPaper ? 'dark' : 'light';

    const urlCache = new Map();
    const getTile = (opts) => {
      const key = JSON.stringify([
        opts.texId,
        opts.color,
        opts.paper,
        opts.density,
        opts.scale,
        opts.seed,
        opts.w,
        opts.h,
      ]);
      if (urlCache.has(key)) return urlCache.get(key);
      let url;
      try {
        url = getMaterialTileURL(
          {
            id: opts.texId,
            color: opts.color,
            paper: opts.paper,
            density: opts.density,
            scale: opts.scale,
            seed: opts.seed,
          },
          opts.w,
          opts.h,
        );
      } catch (_err) {
        url = fallbackTileURL(
          opts.texId,
          opts.color,
          opts.paper,
          opts.density,
          opts.scale,
          opts.seed,
          opts.w,
          opts.h,
        );
      }
      urlCache.set(key, url);
      return url;
    };

    const roleInks = {};
    for (const role of Object.keys(ROLE_SPECS)) {
      const source = state.mix ? role : SINGLE_SPECS[role].role;
      const opts = resolveRole(role);
      if (role === source) setVar(`--tile-${source}`, `url("${getTile(opts)}")`);
      else setVar(`--tile-${role}`, `var(--tile-${source})`);
      roleInks[role] = opts.color;
    }

    for (const el of $$('[data-surface]')) {
      const role = el.getAttribute('data-surface');
      // Tabs manage their own active-only inline background below.
      if (role === 'tabs') continue;
      el.style.backgroundImage = `var(--tile-${role})`;
      const spec = SINGLE_SPECS[role];
      el.style.backgroundSize = state.mix ? '' : `${spec.w}px ${spec.h}px`;
    }

    // Labels naming the texture used per component / role.
    for (const el of $$('[data-tex-label]')) {
      const key = el.getAttribute('data-tex-label');
      const mapped = roleForLabel(key);
      const texId = mapped && ROLE_SPECS[mapped] ? resolveRole(mapped).texId : state.textureId;
      el.textContent = textureLabel(texId, el.getAttribute('data-compact') === '1');
      el.setAttribute('data-texture-id', texId);
    }

    for (const el of $$('[data-chip-ink]')) {
      const role = el.getAttribute('data-chip-ink');
      el.textContent = roleInks[role] || state.color;
    }

    for (let i = 0; i < 3; i++) {
      const em = $(`[data-progress-tex="${i}"]`);
      if (em) em.textContent = getTexture(resolveRole(`progress${i + 1}`).texId)?.title || state.textureId;
    }

    // Material strip: 5 coverage bands (10..90%). Single mode ramps density on current texture;
    // mix mode steps across five role textures so the strip previews the whole palette.
    const bandEls = $$('[data-band-index]');
    bandEls.forEach((el, i) => {
      let opts;
      if (state.mix) {
        const role = STRIP_MIX_ROLES[i % STRIP_MIX_ROLES.length];
        const base = resolveRole(role);
        opts = { ...base, density: BAND_DENSITIES[i], w: 140, h: 72 };
      } else {
        opts = {
          texId: state.textureId,
          color: state.color,
          paper: state.paper,
          density: BAND_DENSITIES[i],
          scale: Number(clamp(state.scale * 0.75, 0.15, 5).toFixed(3)),
          seed: Math.trunc(state.seed),
          w: 140,
          h: 72,
        };
      }
      el.style.backgroundImage = `url("${getTile(opts)}")`;
    });

    // Studio chrome readouts & root data attributes.
    root.setAttribute('data-active-texture', state.textureId);
    root.setAttribute('data-mix', String(state.mix));
    const currentLabelEl = $('[data-studio-current-label]');
    if (currentLabelEl) {
      currentLabelEl.textContent = state.mix
        ? `多材质策展 · 主选 ${textureLabel(state.textureId, true)}`
        : textureLabel(state.textureId);
    }
    const readoutEl = $('[data-studio-readout]');
    if (readoutEl) {
      readoutEl.textContent = `密度 ${Math.round(state.density * 100)}% · 尺度 ${state.scale.toFixed(2)}× · 种子 ${state.seed}`;
    }
    const modeEl = $('[data-studio-mode]');
    if (modeEl) modeEl.textContent = state.mix ? 'MIX · 策展混搭' : 'UNI · 统一材质';

    for (const el of $$('[data-param-color]')) el.textContent = state.color;
    for (const el of $$('[data-param-paper]')) el.textContent = state.paper;
    for (const el of $$('[data-param-density]')) el.textContent = state.density.toFixed(2);
    for (const el of $$('[data-param-scale]')) el.textContent = state.scale.toFixed(2);
    for (const el of $$('[data-param-seed]')) el.textContent = String(state.seed);

    const metricDensityEl = $('[data-metric-density]');
    if (metricDensityEl) metricDensityEl.textContent = String(Math.round(state.density * 100));

    // Smooth progress fills: width transitions via CSS, values gently track ink density.
    for (let i = 0; i < PROGRESS_BASES.length; i++) {
      const val = Math.round(clamp(PROGRESS_BASES[i] + (state.density - 0.5) * 24, 6, 98));
      const fill = $(`[data-progress-fill="${i}"]`);
      const track = $(`[data-progress-track="${i}"]`);
      const label = $(`[data-progress-label="${i}"]`);
      if (fill) fill.style.width = `${val}%`;
      if (track) track.setAttribute('aria-valuenow', String(val));
      if (label) label.textContent = `${val}%`;
    }

    const recipeEl = $('[data-mix-recipe]');
    if (recipeEl) {
      recipeEl.innerHTML = RECIPE_ROWS.map(([label, role]) => {
        const texId = state.mix ? ROLE_SPECS[role].mixId : state.textureId;
        return `<li><span>${label}</span><b>${textureLabel(texId, true)}</b></li>`;
      }).join('');
    }

    renderTabsSurfaces();
  }

  function renderTabsSurfaces() {
    tabBtns.forEach((btn, i) => {
      const selected = i === local.activeTab;
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
      btn.setAttribute('tabindex', selected ? '0' : '-1');
      btn.style.backgroundImage = selected ? 'var(--tile-tabs)' : '';
      btn.style.backgroundSize = selected && !state.mix ? `${detail.w}px ${detail.h}px` : '';
    });
    tabPanels.forEach((panel, i) => {
      panel.hidden = i !== local.activeTab;
    });
  }

  function selectTab(index, moveFocus = false) {
    const n = tabs.length;
    local.activeTab = ((index % n) + n) % n;
    renderTabsSurfaces();
    if (moveFocus && tabBtns[local.activeTab]) tabBtns[local.activeTab].focus();
  }

  function renderFormSummary() {
    const val = inputEl ? inputEl.value.trim() : '';
    const title = val || '未题名';
    const pressure = rangeEl ? rangeEl.value : '64';
    const summary = $(`[data-form-summary]`);
    if (summary) {
      summary.textContent = `《${title}》· ${local.switchOn ? '专色已锁定' : '专色未锁定'} · 油墨压力 ${pressure}/100`;
    }
    const switchState = $('[data-switch-state]');
    if (switchState) switchState.textContent = local.switchOn ? '已锁定' : '未锁定';
    if (rangeOutEl && rangeEl) rangeOutEl.textContent = rangeEl.value;
  }

  function toggleSwitch() {
    local.switchOn = !local.switchOn;
    switchBtn.setAttribute('aria-checked', local.switchOn ? 'true' : 'false');
    renderFormSummary();
  }

  function clearToastTimer() {
    if (toastTimer !== null) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
  }

  function openToast(message) {
    if (destroyed) return;
    clearToastTimer();
    local.toastOpen = true;
    if (toastMsgEl) toastMsgEl.textContent = message;
    toastEl.hidden = false;
    toastEl.classList.add('is-open');
    if (feedbackStatusEl) feedbackStatusEl.textContent = `新通知：${message}`;
    toastTimer = setTimeout(() => {
      toastTimer = null;
      closeToast('通知已自动收起（4.5 秒超时）');
    }, TOAST_DURATION_MS);
  }

  function closeToast(statusText) {
    clearToastTimer();
    local.toastOpen = false;
    if (toastEl) {
      toastEl.hidden = true;
      toastEl.classList.remove('is-open');
    }
    if (statusText && feedbackStatusEl) feedbackStatusEl.textContent = statusText;
  }

  function onClick(event) {
    const tabBtn = event.target.closest('[data-tab-index]');
    if (tabBtn && root.contains(tabBtn)) {
      selectTab(Number(tabBtn.getAttribute('data-tab-index')), false);
      return;
    }
    const btn = event.target.closest('button');
    if (!btn || !root.contains(btn)) return;
    const action = btn.getAttribute('data-action');
    switch (action) {
      case 'primary-click': {
        local.clicks += 1;
        for (const el of $$('[data-click-count]')) el.textContent = String(local.clicks);
        const metricClicks = $('[data-metric-clicks]');
        if (metricClicks) metricClicks.textContent = String(local.clicks);
        const primaryTex = state.mix ? ROLE_SPECS.primary.mixId : state.textureId;
        actionStatusEl.textContent = `第 ${local.clicks} 次压印完成 · 表面肌理 ${textureLabel(primaryTex, true)}`;
        break;
      }
      case 'secondary-click': {
        actionStatusEl.textContent = `描边样张已确认 · 边框肌理 ${textureLabel(state.mix ? ROLE_SPECS.frame.mixId : state.textureId, true)}`;
        break;
      }
      case 'chip-a': {
        local.chipA = !local.chipA;
        chipABtn.setAttribute('aria-pressed', String(local.chipA));
        root.classList.toggle('is-chip-fine', local.chipA);
        actionStatusEl.textContent = local.chipA ? '已叠加「精印网点版」标签 · 主按钮纸签收紧' : '已取下「精印网点版」标签';
        break;
      }
      case 'chip-b': {
        local.chipB = !local.chipB;
        chipBBtn.setAttribute('aria-pressed', String(local.chipB));
        root.classList.toggle('is-emboss', local.chipB);
        actionStatusEl.textContent = local.chipB ? '已启用「厚纸压痕」· 卡片压痕阴影增强' : '已恢复标准纸面压痕';
        break;
      }
      case 'bookmark': {
        local.bookmarked = !local.bookmarked;
        bookmarkBtn.setAttribute('aria-pressed', String(local.bookmarked));
        const label = $('[data-bookmark-label]');
        if (label) label.textContent = local.bookmarked ? '已收藏' : '收藏';
        break;
      }
      case 'toggle-details': {
        local.detailsOpen = !local.detailsOpen;
        detailsBtn.setAttribute('aria-expanded', String(local.detailsOpen));
        detailsPanel.hidden = !local.detailsOpen;
        const label = $('[data-details-label]');
        if (label) label.textContent = local.detailsOpen ? '收起详情' : '展开详情';
        const plus = detailsBtn.querySelector('.ts-plus');
        if (plus) plus.textContent = local.detailsOpen ? '−' : '+';
        break;
      }
      case 'dismiss-alert': {
        local.alertOpen = false;
        alertBox.hidden = true;
        feedbackStatusEl.textContent = '提示条已收起 · 可点击「恢复提示条」重新打开';
        break;
      }
      case 'restore-alert': {
        local.alertOpen = true;
        alertBox.hidden = false;
        feedbackStatusEl.textContent = '提示条已恢复显示';
        break;
      }
      case 'open-toast': {
        openToast(
          `当前材质 ${textureLabel(state.mix ? ROLE_SPECS.hero.mixId : state.textureId, true)} 已同步至 7 组组件，累计压印 ${local.clicks} 次。`,
        );
        break;
      }
      case 'close-toast': {
        closeToast('通知已手动关闭');
        break;
      }
      case 'switch-toggle': {
        // click handler also triggered by keyboard in some environments; keyboard path below
        // calls preventDefault so only one path runs per activation.
        toggleSwitch();
        break;
      }
      case 'cta-tabs': {
        selectTab(1, false);
        tabsPanelEl.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
        feedbackStatusEl.textContent = '已切换至「印刷参数」标签页并滚动定位';
        break;
      }
      case 'cta-toast': {
        openToast(`海报签发到访 · 主色 ${state.color}，纸面 ${state.paper}，${state.mix ? '策展混搭模式' : '统一材质模式'}。`);
        break;
      }
      default:
        break;
    }
  }

  function onInput(event) {
    if (event.target === inputEl || event.target === rangeEl) {
      renderFormSummary();
    }
  }

  function onKeydown(event) {
    const target = event.target;
    if (target === switchBtn || (target && typeof target.closest === 'function' && target.closest('[data-action="switch-toggle"]'))) {
      if (event.key === ' ' || event.key === 'Spacebar' || event.code === 'Space' || event.key === 'Enter') {
        event.preventDefault();
        toggleSwitch();
        return;
      }
    }
    if (target && typeof target.closest === 'function' && target.closest('[role="tab"]')) {
      let next = null;
      if (event.key === 'ArrowRight') next = local.activeTab + 1;
      else if (event.key === 'ArrowLeft') next = local.activeTab - 1;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabBtns.length - 1;
      if (next !== null) {
        event.preventDefault();
        selectTab(next, true);
      }
    }
  }

  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  root.addEventListener('keydown', onKeydown);

  applyMaterials();
  renderFormSummary();

  function getState() {
    return {
      textureId: state.textureId,
      color: state.color,
      paper: state.paper,
      density: state.density,
      scale: state.scale,
      seed: state.seed,
      mix: state.mix,
    };
  }

  function update(partial = {}) {
    if (destroyed) return getState();
    if (partial && typeof partial === 'object') {
      if (typeof partial.textureId === 'string' && partial.textureId) state.textureId = partial.textureId;
      if (partial.color !== undefined && isHexColor(partial.color)) state.color = normalizeHex(partial.color, state.color);
      if (partial.paper !== undefined && isHexColor(partial.paper)) state.paper = normalizeHex(partial.paper, state.paper);
      if (partial.density !== undefined && Number.isFinite(Number(partial.density))) {
        state.density = clamp(Number(partial.density), 0, 1);
      }
      if (partial.scale !== undefined && Number.isFinite(Number(partial.scale))) {
        state.scale = clamp(Number(partial.scale), 0.15, 5);
      }
      if (partial.seed !== undefined && Number.isFinite(Number(partial.seed))) {
        state.seed = Math.trunc(Number(partial.seed));
      }
      if ('mix' in partial) state.mix = Boolean(partial.mix);
    }
    applyMaterials();
    return getState();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    clearToastTimer();
    root.removeEventListener('click', onClick);
    root.removeEventListener('input', onInput);
    root.removeEventListener('keydown', onKeydown);
    root.remove();
  }

  return { update, getState, destroy };
}

export default createComponentStudio;
