import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const src = join(root, 'src');
const allowed = new Set(['src/styles/tokens.css']);
const allowedPrefixes = ['src/mocks/'];
const offenders = [];

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      await walk(full);
      continue;
    }
    if (!/\.(ts|tsx|css)$/.test(entry.name)) continue;
    const rel = relative(root, full).split('\\').join('/');
    if (allowed.has(rel) || allowedPrefixes.some((prefix) => rel.startsWith(prefix))) continue;
    const text = await readFile(full, 'utf8');
    const lines = text.split(/\r?\n/);
    lines.forEach((line, index) => {
      if (/#[0-9a-fA-F]{3,8}\b/.test(line)) {
        offenders.push(`${rel}:${index + 1} ${line.trim()}`);
      }
    });
  }
}

await walk(src);

if (offenders.length) {
  console.error('Raw hex colors are not allowed outside tokens.css:');
  for (const offender of offenders) console.error('  ' + offender);
  process.exit(1);
}
console.log('Token lint: no raw hex colors outside tokens.css.');
