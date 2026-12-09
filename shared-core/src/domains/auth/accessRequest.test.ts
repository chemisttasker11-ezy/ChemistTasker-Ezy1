import { describe, expect, it } from 'vitest';
import { accessDeniedCopy, accessDeniedReason, accessRequestContext, accessRequestHref, accessRequestPath, PHARMACY_ACCESS_HELP } from './accessRequest';

describe('access request context', () => {
  it('keeps the requested local screen and removes private query and fragment values', () => {
    const path = '/dashboard/admin/101/post-shift?ticket=private&email=person@example.test#token';
    expect(accessRequestPath(path)).toBe('/dashboard/admin/101/post-shift');
    expect(accessRequestHref(path)).toBe('/contact?request=access&path=%2Fdashboard%2Fadmin%2F101%2Fpost-shift');
    expect(accessRequestContext(path).message).not.toMatch(/ticket|private|email|token/);
  });

  it.each(['https://other.test/private', '//other.test/private', '/%2f%2fother.test', '/a\\b', '/bad\npath', '/a/../admin', '/path//nested', '/'+ 'a'.repeat(257), null])('rejects unsafe screen context %s', value => {
    expect(accessRequestPath(value)).toBeNull();
    expect(accessRequestHref(value)).toBe('/contact?request=access');
    expect(accessRequestContext(value).message).toContain('review my account access');
  });

  it('supports native screen paths without authorizing them', () => {
    expect(accessRequestContext('/workforce/leave-requests')).toEqual({
      path: '/workforce/leave-requests', subject: 'Access request',
      message: 'Please review my access to /workforce/leave-requests.\n\nI need access because: ',
    });
  });

  it('names the page audience and the current role for a wrong-role page, on web and Expo paths, with no support action', () => {
    expect(accessDeniedCopy('role', { path: '/dashboard/owner/manage-pharmacies?ticket=x', role: 'PHARMACIST' })).toEqual({
      title: 'Access unavailable', message: 'This page is for pharmacy owners. You’re signed in as a pharmacist.', contactSupport: false,
    });
    expect(accessDeniedCopy('role', { path: '/owner/dashboard', role: 'PHARMACIST' }).message).toBe('This page is for pharmacy owners. You’re signed in as a pharmacist.');
    expect(accessDeniedCopy('role', { path: '/next-shifts', role: 'OWNER' }).message).toBe('This page is for pharmacists and pharmacy staff. You’re signed in as a pharmacy owner.');
    expect(accessDeniedCopy('role', { path: '/setup/owner/pharmacy', role: 'OTHER_STAFF' }).message).toBe('This page is for pharmacy owners. You’re signed in as pharmacy staff.');
    expect(accessDeniedCopy('role', { path: '/onboarding/explorer', role: 'ORG_ADMIN' }).message).toBe('This page is for explorers. You’re signed in as an organisation team member.');
    expect(accessDeniedCopy('role', { path: '/dashboard/organization/chat', role: 'EXPLORER' }).message).toBe('This page is for organisation teams. You’re signed in as an explorer.');
    expect(accessDeniedCopy('role', { path: 'https://evil.test/x', role: 'SOMETHING' }).message).toBe('This page is for a different type of account. You’re signed in as another type of account.');
  });

  it('points a missing pharmacy permission to the pharmacy owner or admin by role only, never support, keeping a page-specific first sentence', () => {
    const copy = accessDeniedCopy('permission', { path: '/workforce/roster', role: 'PHARMACIST' });
    expect(copy).toEqual({ title: 'Access unavailable', contactSupport: false,
      message: 'You don’t have access to this at the pharmacy. If you think this is a mistake, contact the pharmacy’s owner or admin.' });
    expect(PHARMACY_ACCESS_HELP).toBe('If you think this is a mistake, contact the pharmacy’s owner or admin.');
    expect(accessDeniedCopy('permission', { detail: 'Your account cannot view this pharmacy rating inbox.' }).message)
      .toBe('Your account cannot view this pharmacy rating inbox. If you think this is a mistake, contact the pharmacy’s owner or admin.');
    expect(copy.message).not.toMatch(/support|ChemistTasker team/i);
  });

  it('offers support only for the account reason, and unknown reasons fall back to the role message', () => {
    expect(accessDeniedCopy('account')).toMatchObject({ title: 'Account Access Paused', contactSupport: true });
    expect(accessDeniedCopy('account').message).toContain('paused pending AHPRA registration review');
    expect(['role', 'permission'].map(reason => accessDeniedCopy(accessDeniedReason(reason)).contactSupport)).toEqual([false, false]);
    for (const value of ['permission', 'account', 'role']) expect(accessDeniedReason(value)).toBe(value);
    for (const value of [undefined, null, '', 'workspace', 'ACCOUNT', 'support', ['account']]) expect(accessDeniedReason(value)).toBe('role');
  });
});
