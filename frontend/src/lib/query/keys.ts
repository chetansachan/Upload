import type { FileFilters } from '../api/types';

export const queryKeys = {
  file: (id: string) => ['file', id] as const,
  files: (filters: FileFilters) => ['files', 'list', filters] as const,
  activeFiles: ['files', 'active'] as const,
  attentionFiles: ['files', 'attention'] as const,
  usage: ['usage'] as const,
  signedUrl: (fileId: string, variant: string) => ['signed-url', fileId, variant] as const,
  webhooks: ['webhooks'] as const,
  deliveries: (endpointId: string) => ['webhook', endpointId, 'deliveries'] as const,
  adminStats: ['admin', 'stats'] as const,
  deadLetters: ['admin', 'dead-letters'] as const,
  health: ['health'] as const,
};
