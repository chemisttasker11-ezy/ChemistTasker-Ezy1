import { getPharmacyWorkerBlock, setPharmacyWorkerBlock } from './api';

export type PrivateWorkerBlockState = {
  blocked: boolean | null;
  loading: boolean;
  saving: boolean;
  confirmation: boolean | null;
  error: string;
  slow: boolean;
  success: string;
};

export const initialPrivateWorkerBlockState: PrivateWorkerBlockState = {
  blocked: null, loading: true, saving: false, confirmation: null, error: '', slow: false, success: '',
};

/** Private manager control. Server permission remains authoritative for every request. */
export function createPrivateWorkerBlockController({ pharmacyId, workerId, isCurrent, onChange }: {
  pharmacyId: number;
  workerId: number;
  /** Live account, session and pharmacy/worker scope, including pre-cleanup renders. */
  isCurrent: () => boolean;
  onChange: (state: PrivateWorkerBlockState) => void;
}) {
  let state = { ...initialPrivateWorkerBlockState };
  let active = true;
  let running = false;
  let slowTimer: ReturnType<typeof setTimeout> | undefined;
  const current = () => active && isCurrent();
  const publish = (next: Partial<PrivateWorkerBlockState>) => {
    if (!current()) return;
    state = { ...state, ...next };
    onChange(state);
  };
  const validate = (result: unknown, expected?: boolean): boolean => {
    const value = result as { pharmacy_id?: unknown; worker_id?: unknown; blocked?: unknown } | null;
    if (!value || value.pharmacy_id !== pharmacyId || value.worker_id !== workerId
      || typeof value.blocked !== 'boolean' || (expected !== undefined && value.blocked !== expected)) {
      throw new Error('The private setting could not be confirmed.');
    }
    return value.blocked;
  };
  const failure = (error: unknown, saving: boolean) => {
    const status = (error as { status?: number; response?: { status?: number } })?.status
      ?? (error as { response?: { status?: number } })?.response?.status;
    return status === 401 ? 'Your session expired. Sign in again to reload this private setting.'
      : status === 403 || status === 404
      ? 'Access to this pharmacy’s private setting is unavailable.'
      : saving ? 'The saved setting could not be confirmed. Check your connection. Retry to reload its current state.'
        : 'The private setting could not be loaded. Check your connection and retry to check its current state.';
  };
  const beginWait = () => { slowTimer = setTimeout(() => publish({ slow: true }), 5000); };
  const endWait = () => { clearTimeout(slowTimer); slowTimer = undefined; publish({ slow: false }); };

  return {
    async load() {
      if (!current() || running) return;
      running = true;
      publish({ loading: true, saving: false, confirmation: null, error: '', slow: false, success: '' });
      beginWait();
      try {
        const result = await getPharmacyWorkerBlock(pharmacyId, workerId);
        if (current()) publish({ blocked: validate(result), loading: false });
      } catch (error) {
        publish({ blocked: null, loading: false, error: failure(error, false) });
      } finally { endWait(); running = false; }
    },
    requestChange() {
      if (!current() || running || state.blocked === null || state.error) return;
      publish({ confirmation: !state.blocked, success: '' });
    },
    cancelConfirmation() {
      if (!current() || running) return;
      publish({ confirmation: null });
    },
    async confirm() {
      const intended = state.confirmation;
      if (!current() || running || intended === null || state.blocked === null || state.error) return;
      running = true;
      publish({ saving: true, confirmation: null, error: '', slow: false, success: '' });
      beginWait();
      try {
        const result = await setPharmacyWorkerBlock(pharmacyId, workerId, intended);
        if (current()) publish({ blocked: validate(result, intended), saving: false,
          success: intended ? 'The worker is now blocked for this pharmacy.' : 'The worker is now unblocked for this pharmacy.' });
      } catch (error) {
        // An unknown response can follow a committed PUT. Reload before another
        // explicit confirmation instead of assuming it failed or flipping back.
        publish({ blocked: null, saving: false, error: failure(error, true) });
      } finally { endWait(); running = false; }
    },
    dispose() { active = false; clearTimeout(slowTimer); },
  };
}
