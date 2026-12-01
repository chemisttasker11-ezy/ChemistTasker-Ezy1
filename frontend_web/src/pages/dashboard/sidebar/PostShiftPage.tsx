import { useNavigate, useLocation } from 'react-router-dom';
import { useState } from 'react';
import type { PostingPurchaseSurface } from '@chemisttasker/shared-core';
import { useAuth } from '../../../contexts/AuthContext';
import { useColorMode } from '../../../theme/sleekTheme';
import apiClient from '../../../utils/apiClient';
import PageHeader from '../../../components/ui/PageHeader';
import PostShiftForm from '../../../../shared/postShift/PostShiftForm';
import ShiftBoardPreview from './ShiftsBoard/components/ShiftBoardPreview';

/** Vite host for the shared Post shift wizard. */
export default function PostShiftPage({ onCompleted }: { onCompleted?: () => void }) {
  const { user, activePersona, activeAdminPharmacyId } = useAuth();
  const navigate = useNavigate();
  const { search, pathname } = useLocation();
  const [formGeneration,setFormGeneration]=useState(0);
  const postingSurface:PostingPurchaseSurface|null=/^\/dashboard\/owner(?:\/|$)/.test(pathname)?'owner'
    :/^\/dashboard\/organization(?:\/|$)/.test(pathname)?'organization':/^\/dashboard\/admin\/[1-9]\d*(?:\/|$)/.test(pathname)?'admin':null;
  const { mode } = useColorMode();
  return (
    <PostShiftForm key={`${user?.id}:${activePersona}:${activeAdminPharmacyId}:${formGeneration}`} onCompleted={onCompleted} user={user} activePersona={activePersona} activeAdminPharmacyId={activeAdminPharmacyId}
      postingSurface={postingSurface} onStartNewPosting={()=>{
        const params=new URLSearchParams(search);params.delete('posting_purchase_id');params.delete('posting_checkout');
        navigate({pathname,search:params.toString()},{replace:true});setFormGeneration(value=>value+1);
      }}
      navigate={to => (typeof to === 'number' ? navigate(to) : navigate(to))} search={search} isDarkMode={mode === 'dark'}
      apiClient={apiClient} renderHeader={(title, subtitle) => <PageHeader title={title} subtitle={subtitle} />}
      renderPreview={draft => <ShiftBoardPreview shift={draft} />} />
  );
}
