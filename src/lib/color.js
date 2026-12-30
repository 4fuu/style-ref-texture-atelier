export function isHexColor(value) {
  if (typeof value !== 'string') return false;
  const s = value.trim();
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s);
}

export function parseHex(hex, fallback = [20, 20, 20]) {
  if (!isHexColor(hex)) return fallback.slice();
  let s = hex.trim().replace(/^#/, '');
  if (s.length === 3) s = s.split('').map((c) => c + c).join('');
  return [
    parseInt(s.slice(0, 2), 16),
    parseInt(s.slice(2, 4), 16),
    parseInt(s.slice(4, 6), 16),
  ];
}

// Canonical lowercase #rrggbb string (useful for cache keys). Fallback must be hex or defaults to #000000.
export function normalizeHex(hex, fallback = '#000000') {
  if (!isHexColor(hex)) {
    return isHexColor(fallback) ? normalizeHex(fallback) : '#000000';
  }
  const rgb = parseHex(hex);
  return '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
}

export function rgbCss(rgb, alpha = 1) {
  const [r, g, b] = rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))));
  return alpha >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(4)})`;
}

export function mixRgb(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

export function luminance(rgb) {
  return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
}

// Perceptual-ish readable text color (#171715 or #ffffff) for a given background rgb.
export function readableTextOn(rgb) {
  return luminance(rgb) > 0.36 ? '#171715' : '#ffffff';
}
