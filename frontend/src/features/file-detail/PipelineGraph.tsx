import { useMemo } from 'react';
import type { FileDetail } from '../../lib/api/types';
import { buildPipelineGraph } from '../../lib/pipeline/buildPipelineGraph';
import { PipelineNode } from './PipelineNode';
import styles from './pipeline.module.css';

export function PipelineGraph({ file, onRetry }: { file: FileDetail; onRetry?: () => void }) {
  const graph = useMemo(
    () => buildPipelineGraph(file),
    [file.jobs, file.detectedMime, file.scanStatus, file.status],
  );

  return (
    <section className={styles.graph} aria-label="Processing pipeline" data-edges={graph.edges.length}>
      <div className={styles.summary}>
        <span>
          {graph.summary.percent}% complete · {graph.summary.done} of {graph.summary.total} tasks
        </span>
        {graph.summary.hasFailure ? <span className="error-text">Some tasks failed</span> : null}
      </div>
      <ol className={styles.nodes}>
        {graph.nodes.map((node) => (
          <PipelineNode
            key={node.id}
            node={node}
            onRetry={
              node.status === 'failed' && node.retryable && onRetry
                ? () => onRetry()
                : undefined
            }
          />
        ))}
      </ol>
    </section>
  );
}
