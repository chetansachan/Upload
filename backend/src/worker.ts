import pino from 'pino';
import { loadConfig } from './config/env';
import { createDb } from './db/client';
import { createRedis } from './queues/connection';
import { createQueues } from './queues/queues';
import { scheduleMaintenanceSweep } from './queues/producers';
import { startWorkers } from './queues/processors';
import { createStorageDriver } from './storage';
import { runSweep } from './modules/jobs/sweeper';

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = pino({
    level: config.LOG_LEVEL,
    redact: ['*.password', '*.secret', '*.refreshToken'],
  });

  const { db } = createDb(config);
  const redis = createRedis(config.REDIS_URL);
  const storage = createStorageDriver(config);
  const queues = createQueues(redis);

  const workers = startWorkers({ db, storage, config, queues, logger });

  await scheduleMaintenanceSweep(queues, config.SWEEP_INTERVAL_MS);
  await runSweep({ db, storage, config, queues, logger }).catch((error) => {
    logger.warn({ err: error }, 'Initial sweep failed');
  });

  logger.info(
    {
      queues: ['image', 'pdf', 'scan', 'webhook', 'maintenance'],
      concurrency: {
        image: config.CONCURRENCY_IMAGE,
        pdf: config.CONCURRENCY_PDF,
        scan: config.CONCURRENCY_SCAN,
        webhook: config.CONCURRENCY_WEBHOOK,
      },
    },
    'Worker started',
  );

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down worker; waiting for active jobs');
    try {
      await workers.close();
      await queues.close().catch(() => undefined);
      await redis.quit().catch(() => undefined);
      await db.destroy();
      process.exit(0);
    } catch (error) {
      logger.error({ err: error }, 'Error during worker shutdown');
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((error) => {
  console.error('Fatal worker startup error', error);
  process.exit(1);
});
