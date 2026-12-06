import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';
import { Errors } from '../../shared/errors';
import { enqueueTask } from '../../queues/producers';
import { createDownloadUrl } from '../downloads/service';
import { performUpload } from './upload.pipeline';
import {
  FILE_STATUSES,
  FileDetailSchema,
  FileListSchema,
  FileParamsSchema,
  ListQuerySchema,
  ReprocessResponseSchema,
  UploadQuerySchema,
  UploadResponseSchema,
  artifactResponse,
  fileResponse,
  jobResponse,
} from './schemas';
import { findAllArtifacts, getOwnedFile, jobsForFile, listFiles } from './repo';

export const filesRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.post(
    '/files',
    {
      config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
      schema: {
        tags: ['files'],
        summary: 'Upload a file',
        description:
          'Streams a multipart file to storage without buffering it. Options must be sent as query parameters ' +
          'because multipart fields that follow the file part are not available to the handler.',
        consumes: ['multipart/form-data'],
        querystring: UploadQuerySchema,
        response: { 202: UploadResponseSchema },
      },
    },
    async (request, reply) => {
      const part = await request.file();
      if (!part) throw Errors.badRequest('NO_FILE', 'Expected a multipart file part');

      const controller = new AbortController();
      request.raw.once('aborted', () => controller.abort());

      const rawLength = request.headers['content-length'];
      const contentLength = rawLength ? Number(rawLength) : undefined;
      const idempotencyHeader = request.headers['idempotency-key'];
      const idempotencyKey = Array.isArray(idempotencyHeader) ? idempotencyHeader[0] : idempotencyHeader;

      const result = await performUpload(
        {
          db: app.db,
          storage: app.storage,
          config: app.config,
          queues: app.queues,
          metrics: app.metrics,
          logger: request.log as never,
        },
        {
          user: { id: request.user.sub },
          source: part.file,
          filename: part.filename,
          declaredMime: part.mimetype,
          contentLength: contentLength !== undefined && Number.isFinite(contentLength) ? contentLength : undefined,
          tasks: request.query.tasks
            ?.split(',')
            .map((task) => task.trim())
            .filter(Boolean),
          callbackUrl: request.query.callbackUrl,
          idempotencyKey,
          signal: controller.signal,
        },
      );

      reply.code(202).header('Location', `/v1/files/${result.fileId}`);
      return {
        id: result.fileId,
        status: result.status,
        ...(result.webhookSecret ? { webhookSecret: result.webhookSecret } : {}),
      };
    },
  );

  app.get(
    '/files',
    {
      schema: {
        tags: ['files'],
        summary: 'List files (cursor pagination)',
        querystring: ListQuerySchema,
        response: { 200: FileListSchema },
      },
    },
    async (request) => {
      const { limit = 20, cursor, status } = request.query;
      const statuses = status
        ?.split(',')
        .map((value) => value.trim())
        .filter(Boolean);
      for (const value of statuses ?? []) {
        if (!FILE_STATUSES.includes(value as (typeof FILE_STATUSES)[number])) {
          throw Errors.badRequest('INVALID_STATUS', `Unknown file status "${value}"`);
        }
      }
      const result = await listFiles(app.db, request.user.sub, {
        limit,
        cursor,
        statuses: statuses?.length ? statuses : undefined,
      });
      return { items: result.items.map(fileResponse), nextCursor: result.nextCursor };
    },
  );

  app.get(
    '/files/:id',
    {
      schema: {
        tags: ['files'],
        summary: 'Get file status, jobs and artifacts',
        params: FileParamsSchema,
        response: { 200: FileDetailSchema },
      },
    },
    async (request) => {
      const file = await getOwnedFile(app.db, request.params.id, request.user.sub);
      if (!file) throw Errors.notFound('FILE_NOT_FOUND', 'File not found');
      const [jobs, artifacts] = await Promise.all([
        jobsForFile(app.db, file.id),
        findAllArtifacts(app.db, file.id),
      ]);
      return {
        ...fileResponse(file),
        jobs: jobs.map(jobResponse),
        artifacts: artifacts.map(artifactResponse),
      };
    },
  );

  app.get(
    '/files/:id/jobs',
    {
      schema: {
        tags: ['files'],
        summary: 'List processing jobs for a file',
        params: FileParamsSchema,
      },
    },
    async (request) => {
      const file = await getOwnedFile(app.db, request.params.id, request.user.sub);
      if (!file) throw Errors.notFound('FILE_NOT_FOUND', 'File not found');
      const jobs = await jobsForFile(app.db, file.id);
      return { items: jobs.map(jobResponse) };
    },
  );

  app.post(
    '/files/:id/reprocess',
    {
      schema: {
        tags: ['files'],
        summary: 'Re-run failed tasks',
        params: FileParamsSchema,
        response: { 202: ReprocessResponseSchema },
      },
    },
    async (request, reply) => {
      const file = await getOwnedFile(app.db, request.params.id, request.user.sub);
      if (!file) throw Errors.notFound('FILE_NOT_FOUND', 'File not found');

      const reset = await app.db
        .updateTable('processing_jobs')
        .set({
          status: 'pending',
          attempts: 0,
          error_code: null,
          error_message: null,
          started_at: null,
          finished_at: null,
          next_retry_at: null,
        })
        .where('file_id', '=', file.id)
        .where('status', '=', 'failed')
        .returningAll()
        .execute();

      if (reset.length === 0) {
        reply.code(202);
        return { id: file.id, status: file.status, enqueued: 0 };
      }

      await app.db
        .updateTable('files')
        .set({ status: 'processing' })
        .where('id', '=', file.id)
        .where('status', '=', 'failed')
        .execute();

      for (const job of reset) {
        await enqueueTask(app.queues, job);
      }

      reply.code(202);
      return { id: file.id, status: 'processing' as const, enqueued: reset.length };
    },
  );

  app.delete(
    '/files/:id',
    {
      schema: {
        tags: ['files'],
        summary: 'Soft-delete a file and release its quota',
        params: FileParamsSchema,
      },
    },
    async (request, reply) => {
      const deleted = await app.db.transaction().execute(async (tx) => {
        const file = await tx
          .selectFrom('files')
          .selectAll()
          .where('id', '=', request.params.id)
          .where('owner_id', '=', request.user.sub)
          .forUpdate()
          .executeTakeFirst();
        if (!file) return false;
        if (file.status === 'deleted') return true;

        await tx
          .updateTable('files')
          .set({ status: 'deleted', deleted_at: new Date(), version: file.version + 1 })
          .where('id', '=', file.id)
          .execute();

        await tx
          .updateTable('users')
          .set({ storage_used_bytes: (eb) => eb('storage_used_bytes', '-', file.size_bytes) })
          .where('id', '=', file.owner_id)
          .where('storage_used_bytes', '>=', file.size_bytes)
          .execute();

        return true;
      });

      if (!deleted) throw Errors.notFound('FILE_NOT_FOUND', 'File not found');
      reply.code(204);
      return null;
    },
  );

  app.get(
    '/files/:id/download-url',
    {
      schema: {
        tags: ['downloads'],
        summary: 'Issue a short-lived signed download URL',
        params: FileParamsSchema,
        querystring: Type.Object({
          variant: Type.Optional(Type.String({ maxLength: 100, default: 'original' })),
          expiresIn: Type.Optional(Type.Integer({ minimum: 1, maximum: 86_400 })),
          disposition: Type.Optional(Type.Union([Type.Literal('attachment'), Type.Literal('inline')])),
        }),
      },
    },
    async (request) =>
      createDownloadUrl(
        { db: app.db, storage: app.storage, config: app.config },
        {
          fileId: request.params.id,
          ownerId: request.user.sub,
          variant: request.query.variant ?? 'original',
          expiresIn: request.query.expiresIn,
          disposition: request.query.disposition,
        },
      ),
  );
};
