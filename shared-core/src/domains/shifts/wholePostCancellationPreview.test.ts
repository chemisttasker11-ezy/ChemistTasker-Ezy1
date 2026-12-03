import { describe, expect, it, vi } from 'vitest';
import { configureApi } from '../../transport/application';
import { fetchWholePostCancellationPreview } from './cancellations';

const response = () => Response.json({ shift_id: 51 });
function configured() {
  let generation = 1;
  const fetchImpl = vi.fn<typeof fetch>(async () => response());
  configureApi({
    baseURL: 'https://example.test/api/v1', getToken: async () => 'synthetic-test-token',
    getSessionGeneration: () => generation, fetchImpl,
  });
  return { fetchImpl, rotate() { generation++; } };
}

describe('whole-post cancellation preview transport', () => {
  it('uses one authenticated GET with the exact abort signal and no body', async () => {
    const { fetchImpl } = configured();
    const controller = new AbortController();
    expect(await fetchWholePostCancellationPreview(51, { expectedSessionGeneration: 1, signal: controller.signal }))
      .toEqual({ shift_id: 51 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, options] = fetchImpl.mock.calls[0];
    expect(String(url)).toBe('https://example.test/api/v1/shifts/51/whole-post-cancellation-preview/');
    expect(options?.method).toBe('GET');
    expect(options?.body).toBeUndefined();
    expect(options?.signal).toBe(controller.signal);
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer synthetic-test-token');
  });

  it('refuses a stale expected session, invalid posting and aborted read before transport', async () => {
    const state = configured();
    const controller = new AbortController(); controller.abort();
    await expect(fetchWholePostCancellationPreview(51, { expectedSessionGeneration: 2 })).rejects.toThrow('Session changed');
    await expect(fetchWholePostCancellationPreview(0)).rejects.toThrow('posting');
    await expect(fetchWholePostCancellationPreview(51, { signal: controller.signal })).rejects.toThrow('cancelled');
    expect(state.fetchImpl).not.toHaveBeenCalled();
  });

  it('does not hand a stale response back when scope is retired during the read', async () => {
    const state = configured();
    const controller = new AbortController();
    state.fetchImpl.mockImplementationOnce(async () => { state.rotate(); return response(); });
    await expect(fetchWholePostCancellationPreview(51)).rejects.toThrow('Session changed');
    state.fetchImpl.mockImplementationOnce(async () => { controller.abort(); return response(); });
    await expect(fetchWholePostCancellationPreview(51, { signal: controller.signal })).rejects.toThrow('cancelled');
  });

  it('passes the established API denial status to the caller', async () => {
    const { fetchImpl } = configured();
    fetchImpl.mockResolvedValueOnce(Response.json({ detail: 'Not found.' }, { status: 404 }));
    await expect(fetchWholePostCancellationPreview(51)).rejects.toMatchObject({ status: 404 });
  });
});
