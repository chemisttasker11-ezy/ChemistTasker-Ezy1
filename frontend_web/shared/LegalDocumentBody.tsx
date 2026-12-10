'use client';

import { Alert, Box, Button, Typography } from '@mui/material';
import { type LegalDocumentKey } from '@chemisttasker/shared-core';
import useLegalDocuments from './useLegalDocuments';

/** One archived wording source for Vite, Next and native browser links. */
export default function LegalDocumentBody({ documentKey, baseUrl, requestedVersion }: { documentKey: LegalDocumentKey; baseUrl: string; requestedVersion: string | null }) {
  const { documents, versions, error, retry } = useLegalDocuments(baseUrl);
  const version = requestedVersion ?? versions?.[documentKey] ?? null;
  if (error) return <Alert severity="error" action={<Button onClick={retry}>Retry</Button>}>{error}</Alert>;
  if (version === null) return <Typography role="status">Loading document…</Typography>;
  if (!documents) return <Typography role="status">Loading document…</Typography>;
  const document = documents[documentKey].versions[version];
  if (!document) return <Alert severity="error">
    This document version is unavailable. Review the current document before agreeing.
    <Box sx={{ mt: 1 }}>
      <Button href={`/${documentKey}`} color="inherit" variant="outlined" sx={{ minHeight: 44, textTransform: 'none' }}>
        View current document
      </Button>
    </Box>
  </Alert>;
  return <>
    <Typography color="text.secondary" variant="subtitle2">Effective date: {document.effective_date} · Version {version}</Typography>
    {document.sections.map(section => <Box key={section.heading} sx={{ mt: 4 }}>
      <Typography variant="h5" gutterBottom>{section.heading}</Typography>
      {section.blocks.map((block, index) => block.kind === 'list-item'
        ? <Typography component="p" key={index} sx={{ pl: 3, mb: 1 }}>• {block.text}</Typography>
        : <Typography key={index} paragraph>{block.text}</Typography>)}
    </Box>)}
  </>;
}
