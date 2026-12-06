import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getExplorerPostFeed, browserPublicTalentFeed, normalizePublicTalentPost, normalizeVerification,
  EMPTY_TALENT_FACETS, talentFeedSessionIsCurrent, type TalentFacets,
} from '@chemisttasker/shared-core';

import { API_BASE_URL } from '../../../../../constants/api';

type FeedState = {
  key: string; scope: string; posts: Record<string, any>[]; totalCount: number;
  facets: TalentFacets; loading: boolean; error: string | null; retrySamePage: boolean;
};
const empty = (key: string, scope: string, loading = true): FeedState => ({
  key, scope, posts: [], totalCount: 0, facets: EMPTY_TALENT_FACETS, loading, error: null, retrySamePage: false,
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
  const controller = useRef<AbortController | null>(null);
  const [state, setState] = useState<FeedState>(() => empty(key, scope, enabled));
  const load = useCallback(async () => {
    if (active.current !== key) return;
    controller.current?.abort();
    const request = ++sequence.current;
    if (!enabled) { setState(empty(key, scope, false)); return; }
    const abort = new AbortController();
    controller.current = abort;
    const sameSession = talentFeedSessionIsCurrent();
    const current = () => active.current === key && sequence.current === request && !abort.signal.aborted && sameSession();
    setState(previous => ({ ...empty(key, scope),
      facets: previous.scope === scope ? previous.facets : EMPTY_TALENT_FACETS }));
    try {
      const params = JSON.parse(queryKey);
      const response: any = publicMode
        ? await browserPublicTalentFeed({ baseUrl: API_BASE_URL }, Number(params.page ?? 1), Number(params.page_size ?? 10), params, abort.signal)
        : await getExplorerPostFeed(params, abort.signal);
      if (!current()) return;
      if (!response || !Array.isArray(response.results) || !Number.isInteger(response.count)) {
        throw new Error('Talent results could not be read. Please retry.');
      }
      setState({ key, scope, posts: response.results.map((post: any) => ({
        ...normalizePublicTalentPost(post), verification: normalizeVerification(post.verification, post.ahpra),
      })), totalCount: response.count, facets: response.facets ?? EMPTY_TALENT_FACETS, loading: false, error: null, retrySamePage: false });
    } catch (error: any) {
      const status = error?.status;
      const retrySamePage = publicMode && (status === 408 || status === 429 ||
        (typeof status === 'number' && status >= 500 && status < 600) ||
        (status == null && error instanceof TypeError));
      if (current()) setState(previous => ({ ...empty(key, scope, false), facets: previous.facets, retrySamePage,
        error: error?.message || 'Talent could not load. Your filters are saved; please retry.' }));
    }
  }, [enabled, key, publicMode, queryKey, scope]);
  useEffect(() => {
    const timer = setTimeout(() => void load(), 200);
    return () => { clearTimeout(timer); sequence.current += 1; controller.current?.abort(); };
  }, [load]);
  const visible = state.key === key ? state : {
    ...empty(key, scope, enabled), facets: state.scope === scope ? state.facets : EMPTY_TALENT_FACETS,
  };
  return { ...visible, reload: load };
};






