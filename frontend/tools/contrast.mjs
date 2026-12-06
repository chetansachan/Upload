import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tokens = JSON.parse(await readFile(join(root, 'design-system/tokens/tokens.json'), 'utf8'));

function rgb(hex) {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  return [0, 2, 4].map((offset) => Number.parseInt(full.slice(offset, offset + 2), 16) / 255);
}

function luminance(hex) {
  const [r, g, b] = rgb(hex).map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

function color(path) {
  const value = path.split('.').reduce((node, key) => node?.[key], tokens.color);
  if (typeof value !== 'string' || !value.startsWith('#')) {
    throw new Error(`Contrast pair references an unknown or non-hex color token: color.${path}`);
  }
  return value;
}

/** Pairs that must reach WCAG AA (4.5:1) for normal text. */
const required = [
  ['text.primary on surface.strong', 'text.primary', 'surface.strong'],
  ['text.primary on surface.muted', 'text.primary', 'surface.muted'],
  ['text.primary on surface.raised', 'text.primary', 'surface.raised'],
  ['text.primary on surface.subtle', 'text.primary', 'surface.subtle'],
  ['text.secondary on surface.strong', 'text.secondary', 'surface.strong'],
  ['text.secondary on surface.muted', 'text.secondary', 'surface.muted'],
  ['text.secondary on surface.raised', 'text.secondary', 'surface.raised'],
  ['link (text.tertiary) on surface.strong', 'text.tertiary', 'surface.strong'],
  ['link (text.tertiary) on surface.raised', 'text.tertiary', 'surface.raised'],
  ['action label on surface.base', 'text.inverse', 'surface.base'],
  ['danger on surface.strong', 'feedback.danger', 'surface.strong'],
  ['warning on surface.strong', 'feedback.warning', 'surface.strong'],
  ['chip ok', 'status.ok.text', 'status.ok.background'],
  ['chip processing', 'status.run.text', 'status.run.background'],
  ['chip attention', 'status.bad.text', 'status.bad.background'],
  ['tile image', 'tile.image.text', 'tile.image.background'],
  ['tile mint', 'tile.mint.text', 'tile.mint.background'],
  ['tile pdf', 'tile.pdf.text', 'tile.pdf.background'],
  ['tile sand', 'tile.sand.text', 'tile.sand.background'],
];

/** Pairs that must stay below AA so nobody uses them as text on that fill. */
const prohibited = [
  ['white on surface.raised (dropzone fill)', 'text.inverse', 'surface.raised'],
  ['white on surface.subtle (segmented track)', 'text.inverse', 'surface.subtle'],
  ['white on tile.image (thumbnail placeholder)', 'text.inverse', 'tile.image.background'],
  ['text.secondary on surface.base (primary fill)', 'text.secondary', 'surface.base'],
  ['text.tertiary on surface.base (primary fill)', 'text.tertiary', 'surface.base'],
];

const pairs = [
  ...required.map(([label, fg, bg]) => [label, fg, bg, 'min']),
  ...prohibited.map(([label, fg, bg]) => [`PROHIBITED ${label}`, fg, bg, 'max']),
];

let failed = false;
console.log('Pair'.padEnd(52), 'Ratio', 'Requirement');
for (const [label, foreground, background, mode] of pairs) {
  const value = ratio(color(foreground), color(background));
  const passes = mode === 'min' ? value >= 4.5 : value < 4.5;
  if (!passes) failed = true;
  console.log(
    label.padEnd(52),
    value.toFixed(2).padStart(5),
    (mode === 'min' ? '>= 4.5' : '< 4.5').padEnd(6),
    passes ? 'OK' : 'FAIL',
  );
}
if (failed) {
  console.error(`\n${required.length} AA pairs and ${prohibited.length} prohibited pairs are enforced.`);
}
process.exit(failed ? 1 : 0);
