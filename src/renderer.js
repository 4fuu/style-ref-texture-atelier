import { renderWithDescriptor } from './core-render.js';
import { getTexture } from './catalog.js';
import { BUILTIN_TEXTURES } from './textures/index.js';

export { TEXTURE_IDS } from './catalog.js';

const registry = new Map();

export function registerTexture(descriptor) {
  if (!descriptor || typeof descriptor.id !== 'string' || typeof descriptor.render !== 'function') {
    throw new TypeError('Texture descriptor must be { id: string, render(env), defaultColor?: hex }');
  }
  registry.set(descriptor.id, descriptor);
  return descriptor;
}

for (const mod of BUILTIN_TEXTURES) registerTexture(mod);

export function getTextureDefaultColor(id) {
  const mod = registry.get(id);
  if (mod && mod.defaultColor) return mod.defaultColor;
  const meta = getTexture(id);
  return meta ? meta.defaultColor : '#2b2b2b';
}

export function renderMaterial(targetCanvas, options = {}) {
  if (!options || typeof options !== 'object') {
    throw new TypeError('renderMaterial options must be an object');
  }
  const descriptor = typeof options.id === 'string' ? registry.get(options.id) : undefined;
  if (!descriptor) {
    throw new Error(`Unknown texture id: ${String(options.id)}`);
  }
  return renderWithDescriptor(targetCanvas, descriptor, options);
}
