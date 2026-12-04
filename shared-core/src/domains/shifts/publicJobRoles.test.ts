import { describe, expect, it } from 'vitest';
import { PUBLIC_JOB_ROLE_LABELS, publicJobRoleCode } from './publicJobRoles';
import { configureApi } from '../../transport/application';
import { getPublicJobBoard } from './api';

describe('public newcomer role query', () => {
  it('keeps all existing clinical role codes and maps the newcomer label to EXPLORER', () => {
    expect(PUBLIC_JOB_ROLE_LABELS.map(publicJobRoleCode)).toEqual(['PHARMACIST', 'INTERN', 'ASSISTANT', 'TECHNICIAN', 'STUDENT', 'EXPLORER']);
    expect(publicJobRoleCode(' explorer ')).toBe('EXPLORER');
    expect(publicJobRoleCode('Unknown role')).toBe('UNKNOWN_ROLE');
  });
  it('passes repeated role filters through the actual anonymous public-board transport', async () => {
    const calls: { path: string; init?: RequestInit }[] = [];
    configureApi({ baseURL: 'https://synthetic.example.test/api/v1', getToken: () => { throw new Error('Public board must not acquire a bearer token'); },
      fetchImpl: (async (url, init) => { calls.push({ path: String(url), init }); return new Response(JSON.stringify({ count: 0, results: [], next: null })); }) as typeof fetch });
    await getPublicJobBoard({ roles: ['New to pharmacy', 'Pharmacist'].map(publicJobRoleCode), page: 2, page_size: 10 });
    const url = new URL(calls[0].path);
    expect(url.pathname).toBe('/api/v1/public-job-board/'); expect(url.searchParams.getAll('roles')).toEqual(['EXPLORER', 'PHARMACIST']);
    expect(url.searchParams.get('page')).toBe('2'); expect(new Headers(calls[0].init?.headers).has('Authorization')).toBe(false);
  });
});
