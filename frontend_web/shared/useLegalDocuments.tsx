'use client';

import { useEffect, useState } from 'react';
import { getLegalDocuments, versionsFromLegalDocuments, type LegalDocumentManifest } from '@chemisttasker/shared-core';

export default function useLegalDocuments(baseUrl?: string) {
  const [documents, setDocuments] = useState<LegalDocumentManifest | null>(null);
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    setDocuments(null);
    setError('');
    getLegalDocuments(baseUrl ? { baseUrl } : undefined).then(value => {
      versionsFromLegalDocuments(value);
      if (current) setDocuments(value);
    }).catch(() => { if (current) setError('Legal documents could not be loaded. Please try again.'); });
    return () => { current = false; };
  }, [baseUrl, attempt]);
  return { documents, versions: documents ? versionsFromLegalDocuments(documents) : null,
    error, retry: () => retry(value => value + 1) };
}
