import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getExplorerPostFeed, getPublicTalentFeed, normalizePublicTalentPost, normalizeVerification,
  EMPTY_TALENT_FACETS, talentFeedSessionIsCurrent, type TalentFacets,
} from '@chemisttasker/shared-core';

type FeedState = {
  key: string; scope: string; posts: Record<string, any>[]; totalCount: number;
  facets: TalentFacets; loading: boolean; error: string | null; errorStatus: number | null;
};
type PendingRead = {
  key: string; abort: AbortController; sameSession: () => boolean; promise?: Promise<void>;
};
const empty = (key: string, scope: string, loading = true): FeedState => ({
  key, scope, posts: [], totalCount: 0, facets: EMPTY_TALENT_FACETS, loading, error: null, errorStatus: null,
});
export const useTalentFeed = (options: {
  enabled?: boolean; publicMode?: boolean; params?: Record<string, unknown>; scopeKey?: string;
} = {}) => {
  const enabled = options.enabled ?? true;
  const publicMode = options.publicMode ?? false;
  const queryKey = JSON.stringify(options.params ?? {});
  const scope = options.scopeKey ?? 'public';
  const key = scope + ':' + publicMode + ':' + queryKey;
  const active = useRef(key);
  active.current = key;
  const sequence = useRef(0);
  const pending = useRef<PendingRead | null>(null);
  const [state, setState] = useState<FeedState>(() => empty(key, scope, enabled));
  const load = useCallback(async () => {
    if (active.current !== key) return;
    const previous = pending.current;
    // Two taps can reach the same callback before React renders the loading state.
    if (enabled && previous?.key === key && !previous.abort.signal.aborted && previous.sameSession()) {
      return previous.promise;
    }
    previous?.abort.abort();
    pending.current = null;
    const request = ++sequence.current;
    if (!enabled) { setState(empty(key, scope, false)); return; }
    const abort = new AbortController();
    const sameSession = talentFeedSessionIsCurrent();
    const flight: PendingRead = { key, abort, sameSession };
    pending.current = flight;
    const current = () => active.current === key && sequence.current === request && !abort.signal.aborted && sameSession();
    setState(previous => ({ ...empty(key, scope),
      facets: previous.scope === scope ? previous.facets : EMPTY_TALENT_FACETS }));
    flight.promise = (async () => {
      try {
        const params = JSON.parse(queryKey);
        const response: any = publicMode
          ? await getPublicTalentFeed(params, abort.signal)
          : await getExplorerPostFeed(params, abort.signal);
        if (!current()) return;
        if (!response || !Array.isArray(response.results) || !Number.isInteger(response.count)) {
          throw new Error('Talent results could not be read. Please retry.');
        }
        setState({ key, scope, posts: response.results.map((post: any) => ({
          ...normalizePublicTalentPost(post), verification: normalizeVerification(post.verification, post.ahpra),
        })), totalCount: response.count, facets: response.facets ?? EMPTY_TALENT_FACETS, loading: false, error: null, errorStatus: null });
      } catch (error: any) {
        if (current()) setState(previous => ({ ...empty(key, scope, false), facets: previous.facets,
          error: error?.message || 'Talent could not load. Your filters are saved; please retry.',
          errorStatus: typeof error?.status === 'number' ? error.status : null }));
      } finally {
        if (pending.current === flight) pending.current = null;
      }
    })();
    return flight.promise;
  }, [enabled, key, publicMode, queryKey, scope]);
  useEffect(() => {
    const timer = setTimeout(() => void load(), 200);
    return () => {
      clearTimeout(timer);
      sequence.current += 1;
      pending.current?.abort.abort();
      pending.current = null;
    };
  }, [load]);
  const visible = state.key === key ? state : {
    ...empty(key, scope, enabled), facets: state.scope === scope ? state.facets : EMPTY_TALENT_FACETS,
  };
  return { ...visible, reload: load };
};
