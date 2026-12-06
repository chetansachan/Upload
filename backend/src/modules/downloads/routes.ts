import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Errors } from '../../shared/errors';
import { contentDispositionHeader } from '../../shared/filenames';
import { verifyDownloadToken } from '../../shared/crypto';
import { getFile } from '../files/repo';
import { parseRange, resolveDownload } from './service';

export const downloadsRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.get(
    '/d/:token',
    {
      config: { public: true },
      schema: { tags: ['downloads'], summary: 'Download through an API-signed token' },
    },
    async (request, reply) => {
      const { token } = request.params as { token: string };
      const payload = verifyDownloadToken(token, app.config.signingKeys);
      if (!payload) throw Errors.unauthorized('Invalid or expired download token');

      const file = await getFile(app.db, payload.fid);
      if (!file || file.status === 'deleted' || file.owner_id !== payload.oid) {
        throw Errors.notFound('FILE_NOT_FOUND', 'File not found');
      }

      const resolved = await resolveDownload(
        { db: app.db, storage: app.storage, config: app.config },
        {
          fileId: file.id,
          ownerId: payload.oid,
          variant: payload.v,
          disposition: payload.disp,
        },
      );

      const rangeHeader = request.headers.range;
      const range = rangeHeader ? parseRange(rangeHeader, resolved.sizeBytes) : null;
      if (rangeHeader && !range) {
        reply.code(416).header('Content-Range', `bytes */${resolved.sizeBytes}`);
        return null;
      }

      const stored = await app.storage.getStream(
        resolved.key,
        range ? { start: range.start, end: range.end } : undefined,
      );

      const disposition = payload.disp ?? 'attachment';
      const length = range ? range.end - range.start + 1 : resolved.sizeBytes;

      reply
        .code(range ? 206 : 200)
        .header('Content-Type', resolved.mime)
        .header('Content-Length', String(length))
        .header('Content-Disposition', contentDispositionHeader(resolved.filename, disposition))
        .header('X-Content-Type-Options', 'nosniff')
        .header('Accept-Ranges', 'bytes')
        .header('Cache-Control', 'private, no-store')
        .header('Content-Security-Policy', 'sandbox');
      if (resolved.checksum) reply.header('ETag', `"${resolved.checksum}"`);
      if (range) reply.header('Content-Range', `bytes ${range.start}-${range.end}/${resolved.sizeBytes}`);

      reply.raw.on('close', () => stored.stream.destroy());
      return reply.send(stored.stream);
    },
  );
};
