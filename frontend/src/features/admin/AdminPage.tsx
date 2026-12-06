import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DatabaseIcon, ServerIcon, StackIcon, SyncIcon } from '@primer/octicons-react';
import { Button, Card, Chip, EmptyState, Skeleton } from '../../design-system/components/ui';
import { useToast } from '../../design-system/components/toast';
import { api } from '../../lib/api/client';
import { problemMessage } from '../../lib/api/problem';
import { ApiError } from '../../lib/api/client';
import {
  useAdminStatsQuery,
  useDeadLettersQuery,
  useHealthQuery,
} from '../../lib/query/hooks';
import { queryKeys } from '../../lib/query/keys';
import styles from './admin.module.css';

const QUEUE_LABELS: Record<string, string> = {
  image: 'Image',
  pdf: 'PDF',
  scan: 'Scan',
  webhook: 'Webhook',
  maintenance: 'Maintenance',
};

export function AdminPage() {
  const stats = useAdminStatsQuery();
  const deadLetters = useDeadLettersQuery();
  const health = useHealthQuery();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [retrying, setRetrying] = useState<string | null>(null);

  const refresh = useCallback(() => {
    void stats.refetch();
    void deadLetters.refetch();
    void health.refetch();
  }, [stats, deadLetters, health]);

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Admin</h1>
          <p className="page-subtitle">Queue health, failed jobs, and dependency status.</p>
        </div>
        <Button icon={<SyncIcon size={14} />} onClick={refresh}>
          Refresh
        </Button>
      </header>

      <Card>
        <h2>Health</h2>
        {health.isLoading ? (
          <Skeleton height={40} />
        ) : health.data ? (
          <ul className={styles.health}>
            {Object.entries(health.data.checks).map(([dependency, ok]) => (
              <li key={dependency} className={styles.healthItem}>
                <span aria-hidden="true" className={ok ? styles.dotOk : styles.dotBad}>
                  ●
                </span>
                <span className={styles.capitalize}>{dependency}</span>
                <Chip tone={ok ? 'ok' : 'bad'}>{ok ? 'ok' : 'degraded'}</Chip>
              </li>
            ))}
            <li className={styles.healthItem}>
              <span
                aria-hidden="true"
                className={health.data.status === 'ok' ? styles.dotOk : styles.dotBad}
              >
                ●
              </span>
              <span>Overall</span>
              <Chip tone={health.data.status === 'ok' ? 'ok' : 'bad'}>{health.data.status}</Chip>
            </li>
          </ul>
        ) : (
          <p role="alert" className="error-text">
            Health check failed.
          </p>
        )}
      </Card>

      <Card>
        <h2>Queues</h2>
        {stats.isLoading ? (
          <Skeleton height={120} />
        ) : stats.data ? (
          <div className={styles.queues}>
            {stats.data.queues.map((queue) => (
              <div key={queue.name} className={styles.queueCard}>
                <h3>
                  <StackIcon size={14} /> {QUEUE_LABELS[queue.name] ?? queue.name}
                </h3>
                <dl className={styles.counts}>
                  <div>
                    <dt>Waiting</dt>
                    <dd>{queue.counts.waiting ?? 0}</dd>
                  </div>
                  <div>
                    <dt>Active</dt>
                    <dd>{queue.counts.active ?? 0}</dd>
                  </div>
                  <div>
                    <dt>Failed</dt>
                    <dd>{queue.counts.failed ?? 0}</dd>
                  </div>
                </dl>
              </div>
            ))}
          </div>
        ) : (
          <p role="alert" className="error-text">
            Could not load queue stats.
          </p>
        )}
        {stats.data ? (
          <p className="small muted">
            {stats.data.deadLetters} dead letter{stats.data.deadLetters === 1 ? '' : 's'} · files:{' '}
            {stats.data.files.map((entry) => `${entry.status} ${entry.count}`).join(' · ') || 'none'}
          </p>
        ) : null}
      </Card>

      <Card>
        <h2>Dead letters</h2>
        {deadLetters.isLoading ? (
          <Skeleton height={100} />
        ) : deadLetters.isError ? (
          <p role="alert" className="error-text">
            Could not load dead letters.
          </p>
        ) : !deadLetters.data || deadLetters.data.items.length === 0 ? (
          <EmptyState icon={<ServerIcon size={20} />} title="No dead letters" description="Nothing is stuck." />
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Dead letters" tabIndex={0}>
            <table className={styles.table}>
              <caption className="visually-hidden">Dead-lettered processing jobs</caption>
              <thead>
                <tr>
                  <th scope="col">Task</th>
                  <th scope="col">Error</th>
                  <th scope="col">File</th>
                  <th scope="col">When</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {deadLetters.data.items.map((letter) => (
                  <tr key={letter.id}>
                    <td>{letter.task}</td>
                    <td>
                      <code>{letter.errorCode ?? 'UNKNOWN'}</code>
                      {letter.errorMessage ? <span className={styles.errorMessage}>{letter.errorMessage}</span> : null}
                    </td>
                    <td>
                      <a href={`/files/${letter.fileId}`} className="mono">
                        {letter.fileId.slice(0, 8)}…
                      </a>
                    </td>
                    <td>{new Date(letter.createdAt).toLocaleString()}</td>
                    <td>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={retrying === letter.jobId}
                        onClick={async () => {
                          setRetrying(letter.jobId);
                          try {
                            await api.retryJob(letter.jobId);
                            await queryClient.invalidateQueries({ queryKey: queryKeys.deadLetters });
                            await queryClient.invalidateQueries({ queryKey: queryKeys.adminStats });
                            toast.push({ title: `Retrying ${letter.task}`, tone: 'info' });
                          } catch (error) {
                            toast.push({
                              title: 'Could not retry the job',
                              description: error instanceof ApiError ? problemMessage(error.problem) : 'Try again.',
                              tone: 'danger',
                            });
                          } finally {
                            setRetrying(null);
                          }
                        }}
                      >
                        Retry
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <h2>Dependencies</h2>
        <ul className={styles.dependencies}>
          <li>
            <DatabaseIcon size={14} /> Postgres is the source of truth.
          </li>
          <li>
            <ServerIcon size={14} /> Redis is transport; the sweeper rebuilds it from Postgres.
          </li>
        </ul>
      </Card>
    </div>
  );
}
