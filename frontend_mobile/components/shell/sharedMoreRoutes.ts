const MORE_PERSONAS = ['admin', 'owner', 'organization', 'pharmacist', 'otherstaff', 'explorer'] as const;
export type MorePersona = (typeof MORE_PERSONAS)[number];

export function moreOriginPersona(path: string): MorePersona | null {
  const [, persona, leaf, extra] = path.split('/');
  return leaf === 'more' && !extra && MORE_PERSONAS.includes(persona as MorePersona) ? persona as MorePersona : null;
}

const SHARED_TOOL_ROOTS = new Set([
  'attendance', 'contact', 'explore', 'finance', 'manager', 'marketplace', 'my-hours',
  'my-leave', 'my-roster', 'next-shifts', 'profile', 'rewards', 'settings', 'share',
  'team-cover', 'workforce', 'workforce-settings', 'workforce-timesheets',
]);

/** Preserve normal tool navigation, without exposing chrome in account gates, scanner flows,
 * native payment/authorisation handoffs, or the Marketplace multi-step posting wizard. */
export function isSharedMoreScreen(path: string): boolean {
  const [pathname] = path.split(/[?#]/, 1);
  if (!pathname.startsWith('/') || pathname.startsWith('//')) return false;
  const [, root, section, ...rest] = pathname.split('/');
  if (!SHARED_TOOL_ROOTS.has(root)) return false;
  if (root === 'share') return section === 'saved';
  if (root === 'profile') return ['ratings', 'network'].includes(section);
  if (root === 'settings') return section === 'mobile';
  if (root === 'marketplace') {
    const [area, step] = rest;
    if (section === 'new' || rest.includes('scan')) return false;
    if (section === 'ethical' && ((area === 'listings' && step === 'new')
      || (area === 'inventory' && step === 'import'))) return false;
  }
  if (root === 'finance' && section === 'invoices' && rest.includes('payment')) return false;
  return true;
}
