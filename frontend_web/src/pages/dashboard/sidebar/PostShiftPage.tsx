import { useNavigate, useLocation } from 'react-router-dom';
import { useRef, useState } from 'react';
import { Alert, Button } from '@mui/material';
import { fetchPostingCopySeed, getApiConfig, type PostingPurchaseSurface } from '@chemisttasker/shared-core';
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
  const { search, pathname } = useLocation();
  const [formGeneration,setFormGeneration]=useState(0);
  const postingSurface:PostingPurchaseSurface|null=/^\/dashboard\/owner(?:\/|$)/.test(pathname)?'owner'
    :/^\/dashboard\/organization(?:\/|$)/.test(pathname)?'organization':/^\/dashboard\/admin\/[1-9]\d*(?:\/|$)/.test(pathname)?'admin':null;
  const { mode } = useColorMode();
  const params = new URLSearchParams(search);
  const wantsCopy = params.has('copy_from') || params.has('copy_pharmacy_id');
  const paymentReturn = params.has('posting_purchase_id') || params.has('posting_checkout');
  const sourceId = positiveId(params.get('copy_from'));
  const pharmacyId = positiveId(params.get('copy_pharmacy_id'));
  const generation = getApiConfig().getSessionGeneration?.();
  const scope = JSON.stringify([user?.id, activePersona, activeAdminPharmacyId, generation, pathname, search]);
  const latestScope = useRef(scope);
  latestScope.current = scope;
  const valid = wantsCopy && !paymentReturn && sourceId && pharmacyId && user?.id && postingSurface
    && params.getAll('copy_from').length === 1 && params.getAll('copy_pharmacy_id').length === 1 && !params.has('edit')
    && hasCapability('MANAGE_ROSTER', pharmacyId)
    && (postingSurface !== 'admin' || (activePersona === 'admin' && activeAdminPharmacyId === pharmacyId));
  if (wantsCopy && !paymentReturn && !valid) {
    return <Alert severity="warning" action={<Button onClick={() => navigate(pathname, { replace: true })}>Start a blank shift</Button>}>
      This shift cannot be copied in the selected pharmacy. No existing post or draft was changed.
    </Alert>;
  }
  const copy = valid && sourceId && pharmacyId ? {
    pharmacyId,
    isCurrent: () => latestScope.current === scope && getApiConfig().getSessionGeneration?.() === generation,
    load: () => fetchPostingCopySeed(sourceId, pharmacyId),
    startBlank: () => navigate({ pathname, search: new URLSearchParams({ pharmacy_id: String(pharmacyId) }).toString() }, { replace: true }),
  } : undefined;
  return (
    <PostShiftForm key={`${user?.id}:${activePersona}:${activeAdminPharmacyId}:${formGeneration}${copy ? `:${scope}` : ''}`} onCompleted={onCompleted} user={user} activePersona={activePersona} activeAdminPharmacyId={activeAdminPharmacyId}
      postingSurface={postingSurface} copy={copy} onStartNewPosting={()=>{
        const next = new URLSearchParams(search);
        next.delete('posting_purchase_id'); next.delete('posting_checkout');
        if (wantsCopy) {
          const explicitSite = positiveId(next.get('pharmacy_id'));
          const site = explicitSite ?? pharmacyId;
          // A completed copy purchase returns to a truly blank normal form.
          navigate({ pathname, search: site ? new URLSearchParams({ pharmacy_id: String(site) }).toString() : '' }, { replace: true });
        } else {
          navigate({ pathname, search: next.toString() }, { replace: true });
        }
        setFormGeneration(value => value + 1);
      }}
      navigate={to => (typeof to === 'number' ? navigate(to) : navigate(to))} search={copy ? '' : search} isDarkMode={mode === 'dark'}
      apiClient={apiClient} renderHeader={(title, subtitle) => <PageHeader title={title} subtitle={subtitle} />}
      renderPreview={draft => <ShiftBoardPreview shift={draft} />} />
  );
}
