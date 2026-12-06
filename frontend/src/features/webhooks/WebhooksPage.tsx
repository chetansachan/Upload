import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  PlusIcon,
  SyncIcon,
  TrashIcon,
  WebhookIcon,
} from '@primer/octicons-react';
import { Button, Card, Chip, EmptyState, Input, Skeleton } from '../../design-system/components/ui';
import { Dialog } from '../../design-system/components/overlays';
import { useToast } from '../../design-system/components/toast';
import { ApiError, api } from '../../lib/api/client';
import type { CreatedWebhook, WebhookEndpoint } from '../../lib/api/types';
import { problemMessage } from '../../lib/api/problem';
import { useDeliveriesQuery, useInvalidateAfterMutation, useWebhooksQuery } from '../../lib/query/hooks';
import { SecretReveal } from '../shared/SecretReveal';
import styles from './webhooks.module.css';

const schema = z.object({
  url: z.string().url('Enter a full URL, including https://.'),
  events: z.array(z.string()).min(1, 'Choose at least one event.'),
});

type Values = z.infer<typeof schema>;

const EVENTS = [
  { value: 'file.processed', label: 'file.processed' },
  { value: 'file.failed', label: 'file.failed' },
];

function Deliveries({ endpoint }: { endpoint: WebhookEndpoint }) {
  const deliveries = useDeliveriesQuery(endpoint.id);
  const toast = useToast();

  if (deliveries.isLoading) return <Skeleton height={80} />;
  if (deliveries.isError) {
    return (
      <p role="alert" className="error-text">
        Could not load deliveries.{' '}
        <button onClick={() => void deliveries.refetch()}>Retry</button>
      </p>
    );
  }
  if (!deliveries.data || deliveries.data.items.length === 0) {
    return <p className="muted small">No deliveries yet. Send a test event to verify the endpoint.</p>;
  }

  return (
    <div className={styles.tableWrap} role="region" aria-label={`Deliveries for ${endpoint.url}`} tabIndex={0}>
      <table className={styles.table}>
        <caption className="visually-hidden">Recent webhook deliveries</caption>
        <thead>
          <tr>
            <th scope="col">Time</th>
            <th scope="col">Event</th>
            <th scope="col">Attempt</th>
            <th scope="col">Status</th>
            <th scope="col">Code</th>
            <th scope="col">Latency</th>
            <th scope="col">Action</th>
          </tr>
        </thead>
        <tbody>
          {deliveries.data.items.map((delivery) => (
            <tr key={delivery.id}>
              <td>{new Date(delivery.createdAt).toLocaleString()}</td>
              <td className="mono">{delivery.eventId.slice(0, 12)}…</td>
              <td>{delivery.attempt}</td>
              <td>
                <Chip
                  tone={
                    delivery.status === 'success' ? 'ok' : delivery.status === 'failed' ? 'bad' : 'run'
                  }
                >
                  {delivery.status}
                </Chip>
              </td>
              <td>{delivery.statusCode ?? '—'}</td>
              <td>{delivery.durationMs !== null ? `${delivery.durationMs} ms` : '—'}</td>
              <td>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    try {
                      await api.redeliverWebhook(endpoint.id, delivery.id);
                      await deliveries.refetch();
                      toast.push({ title: 'Redelivery queued', tone: 'info' });
                    } catch (error) {
                      toast.push({
                        title: 'Could not redeliver',
                        description: error instanceof ApiError ? problemMessage(error.problem) : 'Try again.',
                        tone: 'danger',
                      });
                    }
                  }}
                >
                  Redeliver
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function WebhooksPage() {
  const webhooks = useWebhooksQuery();
  const invalidate = useInvalidateAfterMutation();
  const toast = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [created, setCreated] = useState<CreatedWebhook | null>(null);
  const [secretOpen, setSecretOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<WebhookEndpoint | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { url: '', events: ['file.processed', 'file.failed'] },
  });

  const create = handleSubmit(async (values) => {
    try {
      const endpoint = await api.createWebhook({ url: values.url, events: values.events });
      setCreated(endpoint);
      setCreateOpen(false);
      setSecretOpen(true);
      reset();
      await invalidate.webhooks();
    } catch (error) {
      toast.push({
        title: 'Could not create the webhook',
        description: error instanceof ApiError ? problemMessage(error.problem) : 'Try again.',
        tone: 'danger',
      });
    }
  });

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Webhooks</h1>
          <p className="page-subtitle">Signed delivery of file.processed and file.failed events.</p>
        </div>
        <Button variant="primary" icon={<PlusIcon size={14} />} onClick={() => setCreateOpen(true)}>
          Add endpoint
        </Button>
      </header>

      {webhooks.isLoading ? (
        <Skeleton height={160} />
      ) : webhooks.isError ? (
        <Card>
          <p role="alert" className="error-text">
            Could not load endpoints.{' '}
            <button onClick={() => void webhooks.refetch()}>Retry</button>
          </p>
        </Card>
      ) : !webhooks.data || webhooks.data.items.length === 0 ? (
        <EmptyState
          icon={<WebhookIcon size={24} />}
          title="No webhook endpoints"
          description="Add an https endpoint to receive signed processing events."
          action={
            <Button variant="primary" onClick={() => setCreateOpen(true)}>
              Add endpoint
            </Button>
          }
        />
      ) : (
        <div className={styles.list}>
          {webhooks.data.items.map((endpoint) => {
            const open = expanded === endpoint.id;
            return (
              <Card key={endpoint.id} className={styles.endpoint}>
                <div className={styles.endpointHeader}>
                  <div className={styles.endpointInfo}>
                    <code className={styles.url}>{endpoint.url}</code>
                    <div className={styles.endpointMeta}>
                      <Chip tone={endpoint.isActive ? 'ok' : 'muted'}>
                        {endpoint.isActive ? 'Active' : 'Disabled'}
                      </Chip>
                      <span className="muted small">Events: {endpoint.events.join(', ')}</span>
                      {endpoint.consecutiveFailures > 0 ? (
                        <Chip tone="bad">{endpoint.consecutiveFailures} consecutive failures</Chip>
                      ) : null}
                    </div>
                  </div>
                  <div className={styles.endpointActions}>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<SyncIcon size={14} />}
                      onClick={async () => {
                        try {
                          await api.testWebhook(endpoint.id);
                          toast.push({ title: 'Test event queued', tone: 'info' });
                          void invalidate.webhooks();
                        } catch (error) {
                          toast.push({
                            title: 'Could not send a test event',
                            description: error instanceof ApiError ? problemMessage(error.problem) : 'Try again.',
                            tone: 'danger',
                          });
                        }
                      }}
                    >
                      Send test event
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={open ? <ChevronUpIcon size={14} /> : <ChevronDownIcon size={14} />}
                      aria-expanded={open}
                      aria-controls={`deliveries-${endpoint.id}`}
                      onClick={() => setExpanded(open ? null : endpoint.id)}
                    >
                      Deliveries
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<TrashIcon size={14} />}
                      onClick={() => setDeleteTarget(endpoint)}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
                {open ? (
                  <div id={`deliveries-${endpoint.id}`} className={styles.deliveries}>
                    <Deliveries endpoint={endpoint} />
                  </div>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}

      <Card>
        <h2>Verify signatures</h2>
        <p className={styles.sectionCopy}>
          Every delivery includes <code>X-Signature: t=&lt;unix&gt;,v1=&lt;hex HMAC-SHA256(secret, &quot;t.body&quot;)&gt;</code>{' '}
          and <code>X-Event-Id</code>. Reject stale timestamps and compare in constant time.
        </p>
        <details className={styles.snippets}>
          <summary>Node.js</summary>
          <pre tabIndex={0} aria-label="Node signature verification example">
{`import crypto from 'node:crypto';
const [t, v1] = req.headers['x-signature'].split(',').map((part) => part.split('=')[1]);
const expected = crypto.createHmac('sha256', process.env.WEBHOOK_SECRET)
  .update(\`\${t}.\${rawBody}\`).digest('hex');
if (!crypto.timingSafeEqual(Buffer.from(v1, 'hex'), Buffer.from(expected, 'hex'))) {
  res.status(400).end('bad signature');
}`}
          </pre>
        </details>
        <details className={styles.snippets}>
          <summary>Python</summary>
          <pre tabIndex={0} aria-label="Python signature verification example">
{`import hmac, hashlib
t, v1 = [part.split('=')[1] for part in request.headers['X-Signature'].split(',')]
expected = hmac.new(secret.encode(), f"{t}.{body}".encode(), hashlib.sha256).hexdigest()
if not hmac.compare_digest(expected, v1):
    abort(400)`}
          </pre>
        </details>
      </Card>

      <Dialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Add webhook endpoint"
        description="The endpoint must be a public https URL. Private and metadata addresses are blocked."
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="create-webhook" loading={isSubmitting}>
              Add endpoint
            </Button>
          </>
        }
      >
        <form id="create-webhook" className={styles.form} onSubmit={(event) => void create(event)} noValidate>
          <Input
            label="Endpoint URL"
            type="url"
            placeholder="https://example.com/hooks/files"
            autoComplete="url"
            error={errors.url?.message}
            {...register('url')}
          />
          <fieldset className={styles.events}>
            <legend>Events</legend>
            {EVENTS.map((event) => (
              <label key={event.value} className={styles.eventOption}>
                <input type="checkbox" value={event.value} {...register('events')} />
                <span className="mono">{event.label}</span>
              </label>
            ))}
            {errors.events?.message ? (
              <p role="alert" className="error-text small">
                {errors.events.message}
              </p>
            ) : null}
          </fieldset>
        </form>
      </Dialog>

      <Dialog
        open={secretOpen}
        onOpenChange={(open) => {
          setSecretOpen(open);
          if (!open) setCreated(null);
        }}
        title="Webhook signing secret"
        description="Use this secret to verify X-Signature on deliveries."
      >
        {created ? (
          <SecretReveal
            secret={created.secret}
            onConfirm={() => {
              setSecretOpen(false);
              setCreated(null);
            }}
          />
        ) : null}
      </Dialog>

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete webhook endpoint?"
        description={deleteTarget ? `${deleteTarget.url} will stop receiving events.` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={deleting}
              onClick={async () => {
                if (!deleteTarget) return;
                setDeleting(true);
                try {
                  await api.deleteWebhook(deleteTarget.id);
                  setDeleteTarget(null);
                  await invalidate.webhooks();
                  toast.push({ title: 'Webhook endpoint deleted', tone: 'success' });
                } catch (error) {
                  toast.push({
                    title: 'Could not delete the endpoint',
                    description: error instanceof ApiError ? problemMessage(error.problem) : 'Try again.',
                    tone: 'danger',
                  });
                } finally {
                  setDeleting(false);
                }
              }}
            >
              Delete endpoint
            </Button>
          </>
        }
      >
        <p className="muted">Delivery history for this endpoint is removed with it.</p>
      </Dialog>
    </div>
  );
}
