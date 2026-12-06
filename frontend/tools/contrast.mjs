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
  return path.split('.').reduce((value, key) => value[key], tokens.color);
}

const pairs = [
  ['text.primary on surface.strong', color('text.primary'), color('surface.strong'), 'min'],
  ['text.secondary on surface.strong', color('text.secondary'), color('surface.strong'), 'min'],
  ['link (text.tertiary) on surface.strong', color('text.tertiary'), color('surface.strong'), 'min'],
  ['text.primary on surface.muted', color('text.primary'), color('surface.muted'), 'min'],
  ['text.primary on surface.raised', color('text.primary'), color('surface.raised'), 'min'],
  ['action label on surface.base', color('text.inverse'), color('surface.base'), 'min'],
  ['danger on surface.strong', color('feedback.danger'), color('surface.strong'), 'min'],
  ['warning on surface.strong', color('feedback.warning'), color('surface.strong'), 'min'],
  ['PROHIBITED white on surface.raised', color('text.inverse'), color('surface.raised'), 'max'],
  ['PROHIBITED text.secondary on surface.base', color('text.secondary'), color('surface.base'), 'max'],
];

let failed = false;
console.log('Pair'.padEnd(46), 'Ratio', 'Requirement');
for (const [label, foreground, background, mode] of pairs) {
  const value = ratio(foreground, background);
  const passes = mode === 'min' ? value >= 4.5 : value < 4.5;
  if (!passes) failed = true;
  console.log(label.padEnd(46), value.toFixed(2).padStart(5), mode === 'min' ? '>= 4.5' : '< 4.5', passes ? 'OK' : 'FAIL');
}
process.exit(failed ? 1 : 0);
