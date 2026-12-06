import type { Artifact, FileDetail, Job, TaskName } from '../lib/api/types';

export function mockId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `mock-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function makeJobs(kind: 'image' | 'pdf'): Job[] {
  const tasks: TaskName[] =
    kind === 'image' ? ['scan', 'inspect', 'thumbnail', 'compress'] : ['scan', 'pdf_info', 'pdf_text', 'pdf_preview'];
  const now = new Date().toISOString();
  return tasks.map((task) => ({
    id: mockId(),
    task,
    status: 'pending',
    attempts: 0,
    maxAttempts: task === 'scan' ? 3 : 4,
    errorCode: null,
    errorMessage: null,
    createdAt: now,
    startedAt: null,
    finishedAt: null,
    nextRetryAt: null,
  }));
}

export function makeArtifacts(fileId: string, kind: 'image' | 'pdf', size: number): Artifact[] {
  void fileId;
  if (kind === 'pdf') {
    return [
      { kind: 'pdf_info', variant: 'default', mime: 'application/json', sizeBytes: 180, width: null, height: null, checksum: null },
      { kind: 'text', variant: 'default', mime: 'text/plain; charset=utf-8', sizeBytes: Math.min(6400, Math.max(900, Math.round(size * 0.02))), width: null, height: null, checksum: null },
      { kind: 'preview', variant: 'default', mime: 'image/webp', sizeBytes: 32_000, width: 640, height: 905, checksum: null },
    ];
  }
  return [
    { kind: 'metadata', variant: 'default', mime: 'application/json', sizeBytes: 220, width: null, height: null, checksum: null },
    { kind: 'thumbnail', variant: 'w128', mime: 'image/webp', sizeBytes: 8_200, width: 128, height: 80, checksum: null },
    { kind: 'thumbnail', variant: 'w320', mime: 'image/webp', sizeBytes: 18_400, width: 320, height: 200, checksum: null },
    { kind: 'thumbnail', variant: 'w640', mime: 'image/webp', sizeBytes: 42_000, width: 640, height: 400, checksum: null },
    {
      kind: 'compressed',
      variant: 'default',
      mime: 'image/webp',
      sizeBytes: Math.max(4_096, Math.round(size * 0.55)),
      width: 640,
      height: 400,
      checksum: null,
    },
  ];
}

export interface MakeFileInput {
  name: string;
  mime: string;
  size: number;
  createdAt?: string;
  status?: FileDetail['status'];
  partial?: boolean;
  processedAt?: string | null;
  scanStatus?: FileDetail['scanStatus'];
}

export function makeFile(input: MakeFileInput): FileDetail {
  const id = mockId();
  const kind = input.mime === 'application/pdf' ? 'pdf' : 'image';
  const createdAt = input.createdAt ?? new Date().toISOString();
  const status = input.status ?? 'pending';
  const jobs = makeJobs(kind);
  if (status === 'done' || status === 'failed') {
    for (const job of jobs) {
      job.status = job.task === 'thumbnail' && status === 'failed' ? 'failed' : 'done';
      job.attempts = 1;
      job.startedAt = createdAt;
      job.finishedAt = new Date(Date.now() + 1000).toISOString();
      if (job.status === 'failed') {
        job.errorCode = kind === 'pdf' ? 'PDF_CORRUPT' : 'IMAGE_DECODE_FAILED';
        job.errorMessage = 'Simulated processing failure.';
      }
    }
  }
  return {
    id,
    status,
    partial: input.partial ?? status === 'failed',
    originalName: input.name,
    declaredMime: input.mime,
    detectedMime: input.mime,
    sizeBytes: input.size,
    checksumSha256: `mock-${id.replaceAll('-', '').slice(0, 16)}`,
    scanStatus: input.scanStatus ?? (status === 'pending' ? 'pending' : 'clean'),
    metadata:
      kind === 'image'
        ? { width: 1280, height: 800, format: input.mime.split('/')[1], hasAlpha: false, pages: 1 }
        : { pdf: { pages: 3, encrypted: false, title: input.name } },
    createdAt,
    processedAt: input.processedAt === undefined ? (status === 'done' || status === 'failed' ? new Date().toISOString() : null) : input.processedAt,
    thumbnailUrl: `/mock/assets/${id}/thumbnail:w320`,
    thumbnailExpiresAt: new Date(Date.now() + 300_000).toISOString(),
    jobs,
    artifacts: status === 'done' || status === 'failed' ? makeArtifacts(id, kind, input.size) : [],
  };
}

export function thumbSvg(label: string, variant: string, mime: string): string {
  const escaped = label.replace(/[&<>"']/g, (character) => {
    const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
    return map[character] ?? character;
  });
  const kind = mime === 'application/pdf' ? 'PDF' : 'IMAGE';
  let hash = 0;
  for (const character of label) hash = (hash * 31 + character.charCodeAt(0)) & 0xffffff;
  const hue = hash % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400" role="img" aria-label="${escaped}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="hsl(${hue} 40% 22%)"/>
      <stop offset="1" stop-color="hsl(${(hue + 40) % 360} 45% 12%)"/>
    </linearGradient>
  </defs>
  <rect width="640" height="400" fill="url(#g)"/>
  <text x="32" y="72" fill="#f0f6fc" font-family="system-ui, sans-serif" font-size="22" font-weight="700">${kind}</text>
  <text x="32" y="112" fill="#9198a1" font-family="system-ui, sans-serif" font-size="18">${escaped}</text>
  <text x="32" y="360" fill="#9198a1" font-family="system-ui, sans-serif" font-size="14">${variant}</text>
</svg>`;
}
