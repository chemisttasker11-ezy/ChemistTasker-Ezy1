/** Identity tokens used by Vite, Next and Expo. Platform presentation stays local. */
export const CHEMISTTASKER_BRAND = { navy: '#021F4C', violet: '#421CAD', magenta: '#CD06BA', cyan: '#01C2D9', blue: '#028DE0' } as const;

/** Identity, not permissions: map the active product persona to its brand accent.
 * Do not use these semantic tokens for error, warning, focus or disabled states.
 */
export const CHEMISTTASKER_PERSONA_BRAND = {
  owner: CHEMISTTASKER_BRAND.navy,
  admin: CHEMISTTASKER_BRAND.navy,
  pharmacist: CHEMISTTASKER_BRAND.violet,
  otherStaff: CHEMISTTASKER_BRAND.magenta,
  explorer: CHEMISTTASKER_BRAND.cyan,
  organization: CHEMISTTASKER_BRAND.blue,
} as const;
