import { describe, expect, it } from 'vitest';
import { CHEMISTTASKER_BRAND, CHEMISTTASKER_PERSONA_BRAND } from './brandIdentity';
describe('unchanged cross-platform brand identity', () => {
 it('uses the logo palette exactly (owner, 11 Dec 2026)', () => {
 expect(CHEMISTTASKER_BRAND).toEqual({ navy: '#021F4C', violet: '#421CAD', magenta: '#CD06BA', cyan: '#01C2D9', blue: '#028DE0' });
 });
});

describe('semantic persona accents are distinct from role permissions', () => {
  it('keeps the approved identity mapping without changing platform-specific UI defaults', () => {
    expect(CHEMISTTASKER_PERSONA_BRAND).toEqual({
      owner: '#021F4C', admin: '#021F4C', pharmacist: '#421CAD',
      otherStaff: '#CD06BA', explorer: '#01C2D9', organization: '#028DE0',
    });
  });
});
