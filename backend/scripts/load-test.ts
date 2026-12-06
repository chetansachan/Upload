export {};

/**
 * Simple upload load test. Usage:
 *   BASE_URL=http://localhost:3000 EMAIL=user@example.com PASSWORD=password123 \
 *   CONCURRENCY=10 SIZE_MB=50 DURATION=30 tsx scripts/load-test.ts
 *
 * The API process's RSS is sampled through /metrics? No — sample it externally:
 *   docker stats --no-stream
 */
const baseUrl = process.env.BASE_URL ?? 'http://localhost:3000';
const email = process.env.EMAIL ?? 'user@example.com';
const password = process.env.PASSWORD ?? 'password123';
const concurrency = Number(process.env.CONCURRENCY ?? 10);
const sizeMb = Number(process.env.SIZE_MB ?? 10);
const durationSeconds = Number(process.env.DURATION ?? 20);

const login = await fetch(`${baseUrl}/v1/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email, password }),
});
if (!login.ok) throw new Error(`Login failed: ${login.status} ${await login.text()}`);
const { accessToken } = (await login.json()) as { accessToken: string };

const payload = Buffer.alloc(sizeMb * 1024 * 1024, 0x41);
const deadline = Date.now() + durationSeconds * 1000;
let accepted = 0;
let failed = 0;
let bytes = 0;

async function worker(): Promise<void> {
  while (Date.now() < deadline) {
    const form = new FormData();
    const stamp = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    form.append(
      'file',
      new Blob([Buffer.concat([Buffer.from('%PDF-1.7\n'), payload])], { type: 'application/pdf' }),
      `load-${stamp}.pdf`,
    );
    const started = Date.now();
    const response = await fetch(`${baseUrl}/v1/files?tasks=pdf_info`, {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}` },
      body: form,
    });
    if (response.status === 202) {
      accepted += 1;
      bytes += sizeMb * 1024 * 1024;
      console.log(`202 in ${Date.now() - started}ms`);
    } else {
      failed += 1;
      console.error(`${response.status}: ${(await response.text()).slice(0, 200)}`);
    }
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));
console.log({ accepted, failed, megabytes: Math.round(bytes / 1024 / 1024), durationSeconds });
