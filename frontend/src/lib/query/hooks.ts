import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import type {
  AdminStats,
  DeadLetter,
  HealthReady,
  WebhookDelivery,
  WebhookEndpoint,
} from '../api/types';
import { queryKeys } from './keys';

export function useWebhooksQuery() {
  return useQuery<{ items: WebhookEndpoint[] }>({
    queryKey: queryKeys.webhooks,
    queryFn: () => api.webhooks(),
  });
}

export function useDeliveriesQuery(endpointId: string | undefined) {
  return useQuery<{ items: WebhookDelivery[] }>({
    queryKey: queryKeys.deliveries(endpointId ?? ''),
    enabled: Boolean(endpointId),
    queryFn: () => api.webhookDeliveries(endpointId as string),
  });
}

export function useAdminStatsQuery() {
  return useQuery<AdminStats>({
    queryKey: queryKeys.adminStats,
    queryFn: () => api.adminStats(),
    refetchInterval: 5000,
  });
}

export function useDeadLettersQuery() {
  return useQuery<{ items: DeadLetter[] }>({
    queryKey: queryKeys.deadLetters,
    queryFn: () => api.deadLetters(),
  });
}

export function useHealthQuery() {
  return useQuery<HealthReady>({
    queryKey: queryKeys.health,
    queryFn: () => api.health(),
    refetchInterval: 10_000,
    retry: 0,
  });
}

export function useInvalidateAfterMutation() {
  const queryClient = useQueryClient();
  return {
    webhooks: () => queryClient.invalidateQueries({ queryKey: queryKeys.webhooks }),
    admin: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminStats });
      void queryClient.invalidateQueries({ queryKey: queryKeys.deadLetters });
    },
  };
}
