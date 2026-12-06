import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { triggerDownload, downloadVariant } from '../../src/lib/signed-url/useSignedUrl';
import { api } from '../../src/lib/api/client';

describe('downloadVariant & triggerDownload', () => {
  const originalFetch = globalThis.fetch;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    URL.createObjectURL = vi.fn().mockReturnValue('blob:http://localhost:5173/mock-blob-uuid');
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    vi.restoreAllMocks();
  });

  it('triggers in-page blob download without target="_blank" window navigation', async () => {
    let clickedHref: string | null = null;
    let clickedDownload: string | null = null;
    let clickedTarget: string | null = null;

    const originalAppendChild = document.body.appendChild.bind(document.body);
    vi.spyOn(document.body, 'appendChild').mockImplementation((node) => {
      if (node instanceof HTMLAnchorElement) {
        clickedHref = node.href;
        clickedDownload = node.download;
        clickedTarget = node.target;
        node.click = vi.fn();
        return node;
      }
      return originalAppendChild(node);
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => new Blob(['dummy content'], { type: 'image/png' }),
    });

    await triggerDownload('http://localhost:5173/mock/assets/file-1/original', 'test-file.png');

    expect(clickedHref).toBe('blob:http://localhost:5173/mock-blob-uuid');
    expect(clickedDownload).toBe('test-file.png');
    // Crucial check: target MUST NOT be _blank (which causes tab redirect to /login)
    expect(clickedTarget).not.toBe('_blank');
  });

  it('downloadVariant resolves filename and downloads seamlessly', async () => {
    vi.spyOn(api, 'downloadUrl').mockResolvedValue({
      url: '/mock/assets/file-99/original?token=mock',
      expiresIn: 300,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      mime: 'image/png',
      sizeBytes: 1024,
      filename: 'financial-report.png',
      contentDisposition: 'attachment; filename="financial-report.png"',
    });

    let downloadedFilename = '';
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => new Blob(['dummy'], { type: 'image/png' }),
    });

    vi.spyOn(document.body, 'appendChild').mockImplementation((node) => {
      if (node instanceof HTMLAnchorElement) {
        downloadedFilename = node.download;
        node.click = vi.fn();
        return node;
      }
      return node;
    });

    await downloadVariant('file-99', 'original');

    expect(downloadedFilename).toBe('financial-report.png');
  });
});
