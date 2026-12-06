import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '@chemisttasker/shared-core';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';

type SettingsRead<T> = { status: 'loading' | 'failed' | 'unavailable' } | { status: 'ready'; value: T };

function readFailure(error: unknown) {
  const status = error instanceof ApiError ? error.status : undefined;
  return status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429
    ? 'unavailable' : 'failed';
}

/** Resource-owned read state. Scope/load changes invalidate retained responses before rendering. */
export function useWorkforceSettingsRead<T>(
  pharmacyId: number | null,
  scope: string,
  session: number,
  source: (pharmacyId: number) => Promise<T>,
) {
  const [revision, setRevision] = useState(0);
  const identity = useMemo(() => ({ pharmacyId, scope, session, revision }), [pharmacyId, scope, session, revision]);
  const currentIdentity = useRef(identity);
  currentIdentity.current = identity;
  const [response, setResponse] = useState<{ identity: typeof identity; value: SettingsRead<T> } | null>(null);
  const mounted = useRef(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = () => mounted.current && pharmacyId != null && identity === currentIdentity.current && getSessionGeneration() === session;
  useEffect(() => {
    if (pharmacyId == null || getSessionGeneration() !== session) return;
    let active = true;
    void source(pharmacyId).then(value => {
      if (active && identity === currentIdentity.current && getSessionGeneration() === session) {
        setResponse({ identity, value: { status: 'ready', value } });
      }
    }, error => {
      if (active && identity === currentIdentity.current && getSessionGeneration() === session) {
        setResponse({ identity, value: { status: readFailure(error) } });
      }
    });
    return () => { active = false; };
  }, [identity, pharmacyId, session, source]);

  const result = pharmacyId == null ? null
    : response?.identity === identity ? response.value : { status: 'loading' as const };
  return {
    result,
    current,
    reload: () => { if (current()) setRevision(n => n + 1); },
    replaceReadyValue: (value: T) => { if (current()) setResponse({ identity, value: { status: 'ready', value } }); },
    updateReadyValue: (update: (previous: T) => T) => {
      if (current()) setResponse(previous => previous?.identity === identity && previous.value.status === 'ready'
        ? { identity, value: { status: 'ready', value: update(previous.value.value) } }
        : previous);
    },
  };
}
