import { describe, expect, it } from 'vitest';
import { accessRequestContext, accessRequestHref, accessRequestPath } from './accessRequest';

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
});
