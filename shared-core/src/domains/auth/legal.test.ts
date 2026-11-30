import { describe, expect, it } from 'vitest';
import manifest from './legalDocuments.json';
import { legalDocument, legalDocumentPath, presentedLegalVersions, versionsFromLegalDocuments } from './legal';

describe('versioned legal wording shared by clients', () => {
  it('uses the same archived wording for current and explicit version links', () => {
    const versions = presentedLegalVersions();
    expect(Object.keys(versions).sort()).toEqual(['privacy-policy', 'terms-of-service']);
    expect(legalDocument('terms-of-service')?.sections).toHaveLength(10);
    expect(legalDocument('privacy-policy')?.sections).toHaveLength(13);
    expect(legalDocument('terms-of-service', versions['terms-of-service'])).toEqual(legalDocument('terms-of-service'));
    expect(legalDocument('terms-of-service', 'missing')).toBeNull();
    expect(legalDocumentPath('terms-of-service')).toBe('/terms-of-service?version=2025-06-15.1');
  });
  it('uses the actual fetched version and refuses incomplete or unsupported agreement sets', () => {
    const updated = structuredClone(manifest) as Record<string, any>;
    updated['terms-of-service'].versions.updated = updated['terms-of-service'].versions['2025-06-15.1'];
    updated['terms-of-service'].current = 'updated';
    expect(versionsFromLegalDocuments(updated)['terms-of-service']).toBe('updated');
    delete updated['privacy-policy'];
    expect(() => versionsFromLegalDocuments(updated)).toThrow();
    expect(() => versionsFromLegalDocuments({ ...manifest, unknown: manifest['privacy-policy'] })).toThrow();
  });
});
