import { useEffect, useState } from 'react';
import { API_PATHS } from '@manito/shared';
import { requestStatus } from '../services/api.js';

const pending = { api: 'checking', database: 'checking', checkedAt: null };

export function useServiceStatus() {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    async function check() {
      const [health, readiness] = await Promise.allSettled([
        requestStatus(API_PATHS.health, controller.signal),
        requestStatus(API_PATHS.ready, controller.signal),
      ]);
      if (controller.signal.aborted) return;
      const api = health.value === 'operational' ? 'connected' : 'unavailable';
      const database = ['ready', 'notReady'].includes(readiness.value)
        ? readiness.value
        : 'unknown';
      setResult({ attempt, api, database, checkedAt: new Date() });
    }
    void check();
    return () => controller.abort();
  }, [attempt]);

  return {
    ...(result?.attempt === attempt ? result : pending),
    refresh: () => setAttempt((value) => value + 1),
  };
}
