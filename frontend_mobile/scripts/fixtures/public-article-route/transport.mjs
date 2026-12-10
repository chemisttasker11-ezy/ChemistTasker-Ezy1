import { createChemistTaskerApi } from '@chemisttasker/shared-core';

const scenario = new URLSearchParams(location.search).get('scenario');
const baseUrl = 'https://fixture.invalid/api/v1';
const root = '/api/v1/public-hub/articles/';
const article = {
  id: 31, slug: 'pharmacy-community', title: 'Pharmacy community stories', kind: 'blog', topic: 'career',
  excerpt: 'A local pharmacy’s story of building a welcoming team.', author_name: 'ChemistTasker Editorial',
  read_minutes: 4, published_at: '2026-11-10T03:00:00Z', comments_open: false, reactions: { counts: {}, mine: null },
  cover_url: location.origin + '/fixture-cover.svg', cover_alt: 'Synthetic editorial cover',
  body: 'A welcoming team makes learning together easier.',
};
const nextArticle = { ...article, id: 32, title: 'A second community story', slug: 'another-story' };
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const failure = status => json(status, { detail: 'Synthetic internal article service diagnostic' });

window.articleCalls = [];
window.unexpectedArticleCalls = [];
let release;
const held = new Promise(resolve => { release = resolve; });
window.releaseArticleRead = release;
export const useAuth = () => ({ user: null });
export const openBrowserAsync = async () => { throw new Error('External browser unavailable in fixture'); };
export const chemistTaskerApi = createChemistTaskerApi({
  baseUrl,
  fetchImpl: async (input, options = {}) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    const call = { route: location.pathname, path: url.pathname, query: Object.fromEntries(url.searchParams),
      method: options.method ?? 'GET', authorization: new Headers(options.headers).has('Authorization') };
    window.articleCalls.push(call);
    if (url.origin === 'https://fixture.invalid' && call.method === 'GET' && !call.authorization) {
      if (url.pathname === root) {
        const count = window.articleCalls.filter(c => c.path === root && JSON.stringify(c.query) === JSON.stringify(call.query)).length;
        if (scenario === 'initial' && count === 1) return failure(503);
        if (scenario === 'initial' && count === 2) await held;
        if (scenario === 'states') return json(200, count === 1 ? {} : { results: [], next: null });
        if (scenario === 'empty' && call.query.q) return json(200, { results: [], next: null });
        if (call.query.page === '2') {
          if (scenario === 'pagination' && count === 1) return failure(503);
          return json(200, { results: [nextArticle], next: null });
        }
        const first = call.query.kind === 'news' ? { ...article, kind: 'news' } : article;
        return json(200, { results: [first], next: scenario === 'pagination' ? '?page=2' : null });
      }
      if (url.pathname === root + 'pharmacy-community/') {
        const count = window.articleCalls.filter(c => c.path === url.pathname).length;
        if (scenario === 'missing') return failure(404);
        if (scenario === 'detail' && count === 1) return failure(503);
        if (scenario === 'detail' && count === 2) await held;
        return json(200, article);
      }
      if (url.pathname === root + 'pharmacy-community/comments/') return json(200, { results: [], next: null });
    }
    window.unexpectedArticleCalls.push(call);
    return failure(500);
  },
});
