import { useEffect, useState } from 'react';
import { patientAdminRead } from '../auth/login-api.js';
import { useSession } from '../auth/SessionProvider.jsx';

export function useRead(path, revision = 0, { abortable = false } = {}) {
  const [result, setResult] = useState({});
  const { refresh } = useSession() ?? {};
  useEffect(() => {
    if (!path) return;
    let active = true;
    const controller = abortable ? new AbortController() : undefined;
    patientAdminRead(path, controller?.signal).then(
      (data) => {
        if (active) setResult({ path, revision, data });
      },
      (error) => {
        if (!active) return;
        setResult({ path, revision, error });
        if (error.status === 401) refresh?.(true);
      },
    );
    return () => {
      active = false;
      controller?.abort();
    };
  }, [path, revision, refresh, abortable]);
  return result.path === path && result.revision === revision ? result : {};
}
