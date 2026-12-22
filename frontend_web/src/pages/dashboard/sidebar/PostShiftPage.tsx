import { useNavigate, useLocation } from 'react-router-dom';
import { useCallback, useRef, useState, type ComponentProps } from 'react';
import { Alert, Button } from '@mui/material';
import { fetchPostingCopySeed, getApiConfig, shiftPostingPatterns, type PostingPurchaseSurface } from '@chemisttasker/shared-core';
import { useAuth } from '../../../contexts/AuthContext';
import { useColorMode } from '../../../theme/sleekTheme';
import apiClient from '../../../utils/apiClient';
import PageHeader from '../../../components/ui/PageHeader';
import PostShiftForm from '../../../../shared/postShift/PostShiftForm';
import ShiftBoardPreview from './ShiftsBoard/components/ShiftBoardPreview';

const positiveId = (value: string | null) =>
  value && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;

/** Vite host for the shared Post shift wizard. */
export default function PostShiftPage({ onCompleted }: { onCompleted?: () => void }) {
  const { user, activePersona, activeAdminPharmacyId, hasCapability } = useAuth();
  const navigate = useNavigate();
  const navigateForm: ComponentProps<typeof PostShiftForm>['navigate'] = useCallback(
    to => typeof to === 'number' ? navigate(to) : navigate(to), [navigate],
  );
  const { search, pathname } = useLocation();
  const [formGeneration,setFormGeneration]=useState(0);
  const postingSurface:PostingPurchaseSurface|null=/^\/dashboard\/owner(?:\/|$)/.test(pathname)?'owner'
    :/^\/dashboard\/organization(?:\/|$)/.test(pathname)?'organization':/^\/dashboard\/admin\/[1-9]\d*(?:\/|$)/.test(pathname)?'admin':null;
  const { mode } = useColorMode();
  const params = new URLSearchParams(search);
  const wantsCopy = params.has('copy_from') || params.has('copy_pharmacy_id');
  const wantsPattern = params.has('pattern') || params.has('pattern_pharmacy_id');
  const wantsSeed = wantsCopy || wantsPattern;
  const patternId = params.get('pattern');
  const validPatternId = patternId && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(patternId) ? patternId : null;
  const paymentReturn = params.has('posting_purchase_id') || params.has('posting_checkout');
  const sourceId = positiveId(params.get('copy_from'));
  const pharmacyId = positiveId(params.get(wantsPattern ? 'pattern_pharmacy_id' : 'copy_pharmacy_id'));
  const generation = getApiConfig().getSessionGeneration?.();
  const scope = JSON.stringify([user?.id, activePersona, activeAdminPharmacyId, generation, pathname, search]);
  const latestScope = useRef(scope);
  latestScope.current = scope;
  const isCurrent = () => latestScope.current === scope && getApiConfig().getSessionGeneration?.() === generation;
  const canManage = (site: number) => Boolean(user?.id && postingSurface && isCurrent()
    && hasCapability('MANAGE_ROSTER', site)
    && (postingSurface !== 'admin' || (activePersona === 'admin' && activeAdminPharmacyId === site)));
  const valid = wantsSeed && !paymentReturn && pharmacyId && !params.has('edit') && canManage(pharmacyId)
    && (wantsPattern
      ? !wantsCopy && validPatternId && params.getAll('pattern').length === 1 && params.getAll('pattern_pharmacy_id').length === 1
      : sourceId && params.getAll('copy_from').length === 1 && params.getAll('copy_pharmacy_id').length === 1);
  if (wantsSeed && !paymentReturn && !valid) {
    return <Alert severity="warning" action={<Button onClick={() => navigate(pathname, { replace: true })}>Start a blank shift</Button>}>
      {wantsPattern ? 'This shift pattern cannot be used in the selected pharmacy.' : 'This shift cannot be copied in the selected pharmacy.'} No existing post or draft was changed.
    </Alert>;
  }
  const load = valid && pharmacyId
    ? validPatternId ? () => shiftPostingPatterns.get(pharmacyId, validPatternId)
      : sourceId ? () => fetchPostingCopySeed(sourceId, pharmacyId) : undefined
    : undefined;
  const copy = load && pharmacyId ? {
    pharmacyId, isCurrent, load,
    origin: wantsPattern ? 'pattern' as const : 'history' as const,
    startBlank: () => navigate({ pathname, search: new URLSearchParams({ pharmacy_id: String(pharmacyId) }).toString() }, { replace: true }),
  } : undefined;
  return (
    <PostShiftForm key={`${user?.id}:${activePersona}:${activeAdminPharmacyId}:${formGeneration}${copy ? `:${scope}` : ''}`} onCompleted={onCompleted} user={user} activePersona={activePersona} activeAdminPharmacyId={activeAdminPharmacyId}
      postingSurface={postingSurface} copy={copy}
      pharmacyDetailsHref={site => {
        if (!canManage(site)) return undefined;
        if (postingSurface === 'admin') return `/dashboard/admin/${site}/manage-pharmacies`;
        const details = new URLSearchParams({ workspace: 'internal', pharmacy_id: String(site), view: 'detail', pharmacyId: String(site) });
        return `/dashboard/${postingSurface}/manage-pharmacies/my-pharmacies?${details}`;
      }}
      patterns={!paymentReturn && postingSurface ? { canManage, hrefFor: (site, id) =>
        `${pathname}?${new URLSearchParams({ pattern: id, pattern_pharmacy_id: String(site) })}` } : undefined}
      onStartNewPosting={()=>{
        const next = new URLSearchParams(search);
        next.delete('posting_purchase_id'); next.delete('posting_checkout');
        if (wantsSeed) {
          const explicitSite = positiveId(next.get('pharmacy_id'));
          const site = explicitSite ?? pharmacyId;
          // A completed copy purchase returns to a truly blank normal form.
          navigate({ pathname, search: site ? new URLSearchParams({ pharmacy_id: String(site) }).toString() : '' }, { replace: true });
        } else {
          navigate({ pathname, search: next.toString() }, { replace: true });
        }
        setFormGeneration(value => value + 1);
      }}
      navigate={navigateForm} search={copy ? '' : search} isDarkMode={mode === 'dark'}
      apiClient={apiClient} renderHeader={(title, subtitle) => <PageHeader title={title} subtitle={subtitle} />}
      renderPreview={draft => <ShiftBoardPreview shift={draft} />} />
  );
}
