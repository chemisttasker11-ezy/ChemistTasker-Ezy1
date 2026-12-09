import { useMemo } from 'react';

const params = new URLSearchParams(location.search);
const scenario = params.get('scenario') ?? 'draft';
const android = params.get('platform') === 'android';
const user = scenario === 'signed-out' || scenario === 'loading' ? null : { id: 7, role: 'PHARMACIST', is_mobile_verified: true };
const auth = { user, isLoading: scenario === 'loading' };
const scope = user && android ? { userId: user.id, isCurrent: () => true } : null;
const drafts = scenario === 'draft' && scope ? [{
  id: 'read-only-note', slot: 1, state: 'pending',
  action: { kind: 'note', payload: {
    request_id: '11111111-1111-4111-8111-111111111111', assignment_id: 72, shift_id: 2, slot_id: 31,
    work_date: '2027-01-13', expected_start: '2027-01-12T22:15:00Z', expected_end: '2027-01-13T06:30:00Z',
    observed_at: '2027-01-12T22:30:00Z', note: 'Synthetic handover reminder.',
  } },
}] : [];
const unreachable = name => () => { window.unexpected.push(name); throw new Error('Mutation is outside this fixture: ' + name); };
window.unexpected = [];
window.panelOptions = [];
export const useAuth = () => auth;
export const useWorkspace = () => ({ workspace: 'platform' });
export const getSessionGeneration = () => 1;
export const watchSessionGeneration = () => () => {};
export const useNetInfo = () => ({ isConnected: false, isInternetReachable: false });
// This state seam substitutes the account/device queue only. The fixture does
// not mount automatic replay, read or initialize secure storage, or send a request.
export const useOfflineActions = (auto = false) => useMemo(() => {
  window.panelOptions.push(auto);
  return {
    scope, drafts, busy: false, online: false, offline: true, error: scenario === 'read-error' ? 'Saved changes could not be read.' : '',
    reload: unreachable('reload'), sync: unreachable('sync'), discard: unreachable('discard'),
  };
}, [auto]);
