import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

const dir = join(process.cwd(), 'fixtures');
await mkdir(dir, { recursive: true });

const image = sharp({ create: { width: 800, height: 600, channels: 3, background: '#7c3aed' } });
await image.clone().png().toFile(join(dir, 'good.png'));
await image.clone().jpeg({ quality: 90 }).toFile(join(dir, 'good.jpg'));
await image.clone().webp().toFile(join(dir, 'good.webp'));

// Executable bytes wearing a .jpg name. Must be rejected by magic-byte sniffing.
await writeFile(join(dir, 'fake.jpg'), Buffer.concat([Buffer.from('MZ'), Buffer.alloc(2048, 0x90)]));

// Script-bearing format: rejected outright.
await writeFile(
  join(dir, 'hostile.svg'),
  '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
);

// GIF header with an HTML payload (polyglot): passes the header check, must be
// sanitised by the worker / served as an attachment.
await writeFile(
  join(dir, 'polyglot.gif'),
  Buffer.concat([
    Buffer.from('GIF89a'),
    Buffer.from([0x01, 0x00, 0x01, 0x00, 0x80, 0x00, 0x00]),
    Buffer.from('<html><script>alert(1)</script></html>'),
  ]),
);

// Corrupt PDF: valid header, invalid body.
await writeFile(join(dir, 'corrupt.pdf'), Buffer.from('%PDF-1.7\nthis is not a pdf\n%%EOF'));

// Harmless by design: the EICAR antivirus test string.
await writeFile(
  join(dir, 'eicar.txt'),
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
);

// A pixel bomb would be generated separately (e.g. 30000x30000) to keep this
// script fast; the worker's limitInputPixels guard is unit-tested instead.

console.log(`Fixtures written to ${dir}`);
