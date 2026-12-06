import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';
import { sql } from 'kysely';
import { Errors } from '../../shared/errors';
import { enqueueTask } from '../../queues/producers';
import { getJob } from '../jobs/repo';
import type { AppInstance } from '../../types/app';

const JobParams = Type.Object({ id: Type.String({ format: 'uuid' }) });

export const adminRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.get(
    '/admin/dead-letters',
    {
      config: { roles: ['admin'] },
      schema: { tags: ['admin'], summary: 'List dead-lettered jobs' },
    },
    async (request) => {
      const limit = Number((request.query as { limit?: string }).limit ?? 50);
      const items = await app.db
        .selectFrom('dead_letters')
        .selectAll()
        .orderBy('created_at', 'desc')
        .limit(Math.min(Math.max(limit, 1), 200))
        .execute();
      return {
        items: items.map((item) => ({
          id: item.id,
          jobId: item.job_id,
          fileId: item.file_id,
          task: item.task,
          errorCode: item.error_code,
          errorMessage: item.error_message,
          createdAt: item.created_at.toISOString(),
        })),
      };
    },
  );

  app.post(
    '/admin/jobs/:id/retry',
    {
      config: { roles: ['admin'] },
      schema: { tags: ['admin'], summary: 'Retry a failed job', params: JobParams },
    },
    async (request, reply) => {
      const job = await getJob(app.db, request.params.id);
      if (!job) throw Errors.notFound('JOB_NOT_FOUND', 'Job not found');
      if (job.status !== 'failed') throw Errors.conflict('JOB_NOT_FAILED', 'Only failed jobs can be retried');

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
        .where('id', '=', job.id)
        .where('status', '=', 'failed')
        .returningAll()
        .executeTakeFirst();
      if (!reset) throw Errors.conflict('JOB_NOT_FAILED', 'Job state changed');

      await app.db
        .updateTable('files')
        .set({ status: 'processing' })
        .where('id', '=', job.file_id)
        .where('status', '=', 'failed')
        .execute();

      await enqueueTask(app.queues, reset);
      reply.code(202);
      return { id: reset.id, status: 'pending' as const, task: reset.task };
    },
  );

  app.get(
    '/admin/stats',
    { config: { roles: ['admin'] }, schema: { tags: ['admin'], summary: 'Service statistics' } },
    async () => {
      const filesByStatus = await app.db
        .selectFrom('files')
        .select(['status'])
        .select(sql<number>`count(*)::int`.as('count'))
        .groupBy('status')
        .execute();
      const jobsByStatus = await app.db
        .selectFrom('processing_jobs')
        .select(['status'])
        .select(sql<number>`count(*)::int`.as('count'))
        .groupBy('status')
        .execute();
      const deadLetters = await app.db
        .selectFrom('dead_letters')
        .select(sql<number>`count(*)::int`.as('count'))
        .executeTakeFirst();

      return {
        files: filesByStatus,
        jobs: jobsByStatus,
        deadLetters: Number(deadLetters?.count ?? 0),
        queues: await queueStats(app),
      };
    },
  );

  app.get(
    '/admin/queues',
    { config: { roles: ['admin'] }, schema: { tags: ['admin'], summary: 'Queue depths' } },
    async () => ({ queues: await queueStats(app) }),
  );
};

async function queueStats(app: AppInstance) {
  const queues = [
    { name: 'image', queue: app.queues.image },
    { name: 'pdf', queue: app.queues.pdf },
    { name: 'scan', queue: app.queues.scan },
    { name: 'webhook', queue: app.queues.webhook },
    { name: 'maintenance', queue: app.queues.maintenance },
  ];
  const result = [];
  for (const entry of queues) {
    const counts = await entry.queue.getJobCounts().catch(() => ({}));
    result.push({ name: entry.name, counts });
  }
  return result;
}

