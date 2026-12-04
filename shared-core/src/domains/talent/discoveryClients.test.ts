import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { talentFeedParams, EMPTY_TALENT_FACETS } from '../../talent';
import { normalizePublicTalentPost, type TalentFilters } from './presentation';

const filters: TalentFilters = { search: '', roles: [], states: [], workTypes: [], skills: [], willingToTravel: false, placementSeeker: false };
const tick = async () => { for (let index = 0; index < 12; index += 1) await Promise.resolve(); };
const deferred = () => { let resolve!: (value: any) => void, reject!: (value: any) => void;
  const promise = new Promise<any>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };

function harness(platform: string) {
  const paths: Record<string, string> = {
    Vite: '../../../../frontend_web/src/pages/dashboard/sidebar/TalentBoard/hooks/useTalentFeed.ts',
    Next: '../../../../frontend_web/landing_next/migrated/pages/dashboard/sidebar/TalentBoard/hooks/useTalentFeed.ts',
    Expo: '../../../../frontend_mobile/roles/shared/talent-board/useTalentFeed.ts',
  };
  const state: any[] = [], effects: Array<() => void> = [], cleanup: any[] = [];
  let cursor = 0, writes = 0, session = 1;
  const same = (a: any[], b: any[]) => a && a.length === b.length && a.every((value, index) => value === b[index]);
  const react = {
    useState(initial: any) { const index = cursor++; if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], (next: any) => { writes++; state[index] = typeof next === 'function' ? next(state[index]) : next; }]; },
    useRef(initial: any) { return state[cursor++] ??= { current: initial }; },
    useCallback(fn: any, deps: any[]) { const index = cursor++; if (!state[index] || !same(state[index].deps, deps)) state[index] = { deps, fn }; return state[index].fn; },
    useEffect(fn: any, deps: any[]) { const index = cursor++; if (!same(state[index], deps)) effects.push(() => { cleanup[index]?.(); cleanup[index] = fn(); }); state[index] = deps; },
  };
  const calls: Array<{ mode: string; params: any; signal: AbortSignal }> = [], queue: any[] = [];
  const get = (mode: string, params: any, signal: AbortSignal) => {
    calls.push({ mode, params, signal });
    const next = queue.shift();
    if (!next) return Promise.reject(new Error('Missing page fixture'));
    if (next instanceof Error) return Promise.reject(next);
    return next.promise ?? Promise.resolve(next);
  };
  const core = { EMPTY_TALENT_FACETS, normalizePublicTalentPost, normalizeVerification: () => null,
    talentFeedSessionIsCurrent: () => { const captured = session; return () => captured === session; },
    getExplorerPostFeed: (params: any, signal: AbortSignal) => get('account', params, signal),
    getPublicTalentFeed: (params: any, signal: AbortSignal) => get('public', params, signal),
    browserPublicTalentFeed: (_: any, page: number, pageSize: number, params: any, signal: AbortSignal) => get('public', { ...params, page, page_size: pageSize }, signal),
  };
  const exports: any = {};
  const compiled = ts.transpileModule(readFileSync(new URL(paths[platform], import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  new Function('exports', 'require', 'setTimeout', 'clearTimeout', compiled)(exports, (id: string) => {
    if (id === 'react') return react;
    if (id === '@chemisttasker/shared-core') return core;
    if (id.endsWith('/constants/api')) return { API_BASE_URL: 'https://example.test/api/v1' };
    throw new Error('Unexpected import ' + id);
  }, (fn: () => void) => { fn(); return 1; }, () => {});
  const render = (props: any) => { cursor = 0; const value = exports.useTalentFeed(props); while (effects.length) effects.shift()!(); return value; };
  return { queue, calls, render, unmount: () => cleanup.forEach(fn => fn?.()), writes: () => writes, switchSession: () => { session++; } };
}

describe('live paged talent client adapters', () => {
  it.each(['Vite', 'Next', 'Expo'])('%s sends server filters once and rejects stale query/account/unmount replies', async platform => {
    const app = harness(platform);
    const params = talentFeedParams({ ...filters, roles: ['Pharmacist'], states: ['NSW'], minHourlyRate: '60', maxHourlyRate: '80',
      originLatitude: 0, originLongitude: 151, maxDistanceKm: '25' }, 2, 10, 'PUBLIC42');
    const props = { publicMode: true, scopeKey: 'A', params };
    app.queue.push({ count: 31, results: [{ id: 11 }], facets: { ...EMPTY_TALENT_FACETS, states: ['NSW', 'VIC'] } });
    app.render(props); await tick();
    let value = app.render(props);
    expect(app.calls).toHaveLength(1);
    expect(app.calls[0]).toMatchObject({ mode: 'public', params: { page: 2, page_size: 10, roles: '["Pharmacist"]', states: '["NSW"]',
      min_hourly_rate: '60', max_hourly_rate: '80', origin_latitude: 0, origin_longitude: 151, max_distance_km: '25', reference_code: 'PUBLIC42' } });
    expect(value.totalCount).toBe(31); expect(value.posts.map((row: any) => row.id)).toEqual([11]);
    expect(value.facets.states).toEqual(['NSW', 'VIC']);
    const staleReload = value.reload;
    const old = deferred(), latest = deferred();
    app.queue.push(old);
    const oldProps = { ...props, params: talentFeedParams({ ...filters, search: 'old' }) };
    expect(app.render(oldProps).posts).toEqual([]);
    app.queue.push(latest);
    const nextProps = { ...props, publicMode: false, scopeKey: 'B', params: talentFeedParams({ ...filters, savedOnly: true }) };
    value = app.render(nextProps); expect(value.posts).toEqual([]);
    await staleReload();
    expect(app.calls).toHaveLength(3); // old mounted callbacks cannot cancel the new scope's request
    latest.resolve({ count: 1, results: [{ id: 77, is_liked_by_me: true }], facets: EMPTY_TALENT_FACETS });
    old.resolve({ count: 999, results: [{ id: 66 }] }); await tick();
    value = app.render(nextProps);
    expect(value.posts.map((row: any) => row.id)).toEqual([77]); expect(value.totalCount).toBe(1);
    expect(app.calls[1].signal.aborted).toBe(true);
    const afterUnmount = deferred(); app.queue.push(afterUnmount);
    void value.reload(); app.unmount(); const writes = app.writes();
    afterUnmount.resolve({ count: 1, results: [{ id: 90 }] }); await tick();
    expect(app.writes()).toBe(writes);
  });

  it.each(['Vite', 'Next', 'Expo'])('%s preserves filters for retry and drops a response from an expired session', async platform => {
    const app = harness(platform), props = { params: talentFeedParams({ ...filters, search: 'Sydney' }), scopeKey: 'A' };
    app.queue.push(new Error('Offline')); app.render(props); await tick();
    let value = app.render(props); expect(value.error).toBe('Offline'); expect(value.posts).toEqual([]);
    app.queue.push({ count: 0, results: [], facets: EMPTY_TALENT_FACETS });
    await value.reload(); value = app.render(props);
    expect(value.error).toBeNull(); expect(value.loading).toBe(false);
    expect(app.calls[1].params).toEqual(props.params);
    const pending = deferred(); app.queue.push(pending); void value.reload();
    app.switchSession(); const writes = app.writes();
    pending.resolve({ count: 1, results: [{ id: 1 }] }); await tick();
    expect(app.writes()).toBe(writes); app.unmount();
  });
});
