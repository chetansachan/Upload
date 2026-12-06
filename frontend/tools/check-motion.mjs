import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const src = join(root, 'src');
const offenders = [];
const pattern = /\b(duration|delay|stagger)\s*:\s*(?:-?\d|\[)/;

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      await walk(full);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    const rel = relative(root, full).split('\\').join('/');
    if (rel.startsWith('src/motion/')) continue;
    if (rel.startsWith('src/mocks/')) continue;
    const text = await readFile(full, 'utf8');
    text.split(/\r?\n/).forEach((line, index) => {
      if (pattern.test(line)) offenders.push(`${rel}:${index + 1} ${line.trim()}`);
    });
  }
}

await walk(src);

if (offenders.length) {
  console.error('Numeric GSAP timing literals are not allowed outside src/motion/:');
  for (const offender of offenders) console.error('  ' + offender);
  process.exit(1);
}
console.log('Motion lint: all GSAP timings come from motion tokens.');
