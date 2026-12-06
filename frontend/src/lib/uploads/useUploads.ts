import { useMemo } from 'react';
import { useStore } from 'zustand';
import { uploadStore } from './instance';
import type { UploadRecord } from './store';

export function useUploadRecords(): UploadRecord[] {
  const order = useStore(uploadStore, (state) => state.order);
  const records = useStore(uploadStore, (state) => state.records);
  return useMemo(
    () => order.map((id) => records[id]).filter((record): record is UploadRecord => Boolean(record)),
    [order, records],
  );
}

export function useUploadCounts() {
  const records = useUploadRecords();
  return useMemo(() => {
    const uploading = records.filter((record) =>
      ['queued', 'validating', 'uploading', 'retrying', 'paused'].includes(record.status),
    ).length;
    const accepted = records.filter((record) => record.status === 'accepted').length;
    const failed = records.filter((record) => record.status === 'failed' || record.status === 'rejected').length;
    return { uploading, accepted, failed, total: records.length };
  }, [records]);
}
