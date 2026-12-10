import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getOnboardingDetail } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { useUnsavedChangesGuard } from '../forms/useUnsavedChangesGuard';

type Worker = 'pharmacist' | 'otherstaff';
type LoadState = 'loading' | 'ready' | 'unavailable' | 'failed';

export function useWorkerBasicInfoScope(role: 'PHARMACIST' | 'OTHER_STAFF') {
  const { user, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  if (user?.role !== role || typeof user.id !== 'number' || identityGeneration !== generation) return null;
  return { generation, key: `${generation}:${user.id}` };
}

export function useWorkerBasicInfo<T extends object>(role: Worker, generation: number) {
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [attempt, setAttempt] = useState(0);
  const [form, setForm] = useState<T>({} as T);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const retrying = useRef(false);
  const mounted = useRef(false);
  const saveRef = useRef<(() => Promise<boolean | void>) | null>(null);
  const unsaved = useUnsavedChangesGuard(form, { enabled: loadState === 'ready', onSave: () => saveRef.current?.(), saving });
  const markClean = useRef(unsaved.markClean);
  const isCurrent = useCallback(() => mounted.current && getSessionGeneration() === generation, [generation]);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useLayoutEffect(() => { markClean.current = unsaved.markClean; }, [unsaved.markClean]);

  useEffect(() => {
    let active = true;
    const current = () => active && isCurrent();
    const read = async () => {
      if (!current()) return;
      try {
        const data = await getOnboardingDetail(role);
        if (!current()) return;
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          setLoadState('failed');
          return;
        }
        setForm(data as T);
        markClean.current(data as T);
        setLoadState('ready');
      } catch (error) {
        if (!current()) return;
        const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined;
        setLoadState(status === 401 || status === 403 || status === 404 ? 'unavailable' : 'failed');
      } finally {
        if (current()) retrying.current = false;
      }
    };
    void read();
    return () => { active = false; };
  }, [attempt, isCurrent, role]);

  const retry = () => {
    if (!isCurrent() || loadState !== 'failed' || retrying.current) return;
    retrying.current = true;
    setLoadState('loading');
    setAttempt(value => value + 1);
  };
  const beginSave = () => {
    if (!isCurrent() || loadState !== 'ready' || savingRef.current) return false;
    savingRef.current = true;
    setSaving(true);
    return true;
  };
  const finishSave = () => {
    savingRef.current = false;
    if (isCurrent()) setSaving(false);
  };
  return { loadState, form, setForm, retry, saving, beginSave, finishSave, saveRef, isCurrent, markClean: unsaved.markClean };
}
