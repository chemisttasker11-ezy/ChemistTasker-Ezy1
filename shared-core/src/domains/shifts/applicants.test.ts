import { expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { fetchShiftInterests } from './api';

it('loads every applicant page through the canonical endpoint and preserves server ordering', async () => {
  const urls: URL[] = [];
  configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => null,
    getSessionGeneration: () => 1, fetchImpl: (async input => {
      const url = new URL(String(input)); urls.push(url);
      return new Response(JSON.stringify(url.searchParams.get('page') === '1'
        ? { results: [{ id: 9, expressed_at: '2026-11-01T00:00:00Z', slot_id: 4 }], next: 'https://untrusted.test/?page=2' }
        : { results: [{ id: 2, expressed_at: '2026-11-02T00:00:00Z', slot_id: null }], next: null }),
      { headers: { 'content-type': 'application/json' } });
    }) as typeof fetch });
  const rows = await fetchShiftInterests({ shiftId: 31, userId: 72 });
  expect(rows.map(row => row.id)).toEqual([9, 2]);
  expect(rows.map(row => row.slotId)).toEqual([4, null]);
  expect(rows[0].expressedAt).toBe('2026-11-01T00:00:00Z');
  expect(urls.map(url => url.origin + url.pathname)).toEqual(Array(2).fill('https://example.test/api/v1/shift-interests/'));
  expect(urls.map(url => Object.fromEntries(url.searchParams))).toEqual([
    { shift: '31', user: '72', page: '1' }, { shift: '31', user: '72', page: '2' },
  ]);
});

it('does not return an apparently complete applicant list if page two fails', async () => {
  configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => null, getSessionGeneration: () => 1,
    fetchImpl: (async input => new Response(JSON.stringify(new URL(String(input)).searchParams.get('page') === '1'
      ? { results: [{ id: 1 }], next: '?page=2' } : { detail: 'Please retry' }), {
      status: new URL(String(input)).searchParams.get('page') === '1' ? 200 : 503,
      headers: { 'content-type': 'application/json' },
    })) as typeof fetch });
  await expect(fetchShiftInterests({ shiftId: 31 })).rejects.toThrow();
});

it.each([true, false])('rejects a delayed applicant page after session change (next page=%s)', async hasNext => {
  let generation = 1, release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const fetchImpl = vi.fn(async () => {
    await gate;
    return new Response(JSON.stringify({ results: [{ id: 1 }], next: hasNext ? '?page=2' : null }),
      { headers: { 'content-type': 'application/json' } });
  });
  configureApi({ baseURL: 'https://example.test/api/v1', getToken: async () => null,
    getSessionGeneration: () => generation, fetchImpl });
  const pending = fetchShiftInterests({ shiftId: 31 });
  await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledOnce());
  generation += 2;
  release();
  await expect(pending).rejects.toThrow(/Session changed/);
  expect(fetchImpl).toHaveBeenCalledOnce();
});
