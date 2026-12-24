import { useCallback, useEffect, useState } from 'react';
import { ApiResponse } from '../../api/client';

/** Shared read-only loader with cleanup & retry for Guest portal endpoints. */
export function useGuestData<T>(fetcher: () => Promise<ApiResponse<T>>) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const reload = useCallback(() => {
    setReloadTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    (async () => {
      try {
        const res = await fetcher();
        const payload = (res as ApiResponse<T>)?.data ?? (res as unknown as T);
        if (active) {
          if (!payload) {
            setError('Unable to load guest portal information.');
          } else {
            setData(payload);
          }
        }
      } catch (err: any) {
        if (active) {
          setError(err?.userMessage || err?.message || 'Unable to load guest portal information.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [fetcher, reloadTick]);

  return { data, loading, error, reload };
}
