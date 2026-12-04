import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../../transport/errors';
import { chainPharmacyUpdateMessage, settleChainPharmacyBatch } from './chainPharmacyUpdates';

const ownerChainLimit = 'A pharmacy can belong to only one active owner chain. Remove its existing chain link before adding it here.';

describe('public chain pharmacy update error', () => {
  it.each([ownerChainLimit, [ownerChainLimit]])('recognises only the exact D17 field', field => {
    expect(chainPharmacyUpdateMessage(new ApiError('transport message', 400, { pharmacy_ids: field })))
      .toBe('This pharmacy already belongs to another owner chain. Remove it from that chain before adding it here.');
  });

  it('does not disclose unrelated payload or runtime details', () => {
    for (const error of [
      new Error('private exception'),
      new ApiError('private HTTP 400', 400, { pharmacy_ids: 'private field' }),
      new ApiError('private HTTP 400', 400, { detail: ownerChainLimit }),
      new ApiError('private HTTP 400', 400, { pharmacy_ids: [ownerChainLimit, 'private field'] }),
      new ApiError('private HTTP 403', 403, { pharmacy_ids: ownerChainLimit }),
      new ApiError('private HTTP 500', 500, { pharmacy_ids: ownerChainLimit }),
    ]) {
      expect(chainPharmacyUpdateMessage(error)).toBeUndefined();
    }
  });

  it('is used by the existing Vite and Expo pharmacy update handlers', () => {
    for (const [path, start, end] of [
      ['../../../../frontend_web/src/pages/dashboard/sidebar/ChainPage.tsx', 'async function saveManagePharmacies()', 'const logoSrc'],
      ['../../../../frontend_mobile/roles/owner/chain/ChainScreen.tsx', 'const editPharmacy = async', 'const requestRemove'],
    ]) {
      const source = readFileSync(new URL(path, import.meta.url), 'utf8');
      const handler = source.slice(source.indexOf(start), source.indexOf(end));
      expect(handler).toContain('chainPharmacyUpdateMessage(');
      expect(handler).not.toMatch(/\.message\b/);
    }
  });

  it('preserves a refusal but waits for all in-flight changes before refresh', async () => {
    const failure = new ApiError(ownerChainLimit, 400, { pharmacy_ids: ownerChainLimit });
    let resolveLast!: (value: unknown) => void;
    const last = new Promise(resolve => { resolveLast = resolve; });
    let observed: unknown;
    const settled = settleChainPharmacyBatch([Promise.reject(failure), last])
      .catch(error => { observed = error; });
    await Promise.resolve();
    await Promise.resolve();
    expect(observed).toBeUndefined();
    resolveLast('created');
    await settled;
    expect(observed).toBe(failure);
  });
});
