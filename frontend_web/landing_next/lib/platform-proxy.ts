import 'server-only';
import { NextRequest } from 'next/server';
import { canonicalApiRoot } from './api-root.mjs';
export async function platformProxy(request: NextRequest, path: string, method = request.method, baseOverride?: string) {
  // Referee capabilities use the shared client's bounded token alphabet.
  // Only these two token segments may contain colons; Django verifies the signature.
  const refereeToken = /^onboarding\/(?:submit-reference|referee-reject)\/([A-Za-z0-9_:-]{1,256})\/$/.exec(path)?.[1];
  if (path.split('/').some((segment, index) => segment === '..' ||
      (!/^[A-Za-z0-9_.~-]*$/.test(segment) && !(index === 2 && segment === refereeToken)))) return Response.json({detail:'Invalid API path.'},{status:400});
  const expected = process.env.NEXT_PUBLIC_SITE_URL ? new URL(process.env.NEXT_PUBLIC_SITE_URL).origin : `${request.nextUrl.protocol}//${request.headers.get('host')}`;
  const origin = request.headers.get('origin');
  const normalizedExpected = expected.replace('127.0.0.1', 'localhost');
  const normalizedOrigin = origin?.replace('127.0.0.1', 'localhost');
  const originMatches = origin != null && (origin === expected || normalizedOrigin === normalizedExpected);
  if (!['GET','HEAD','OPTIONS'].includes(method) && !originMatches) return Response.json({detail:'Request origin could not be verified.'},{status:403});
  const headers = new Headers();
  for (const name of ['authorization','content-type','accept','cookie','origin','x-csrftoken','x-client-platform','x-device-token','idempotency-key']) { const value=request.headers.get(name); if(value) headers.set(name,value); }
  headers.set('x-forwarded-proto',new URL(expected).protocol.replace(':',''));
  const base=canonicalApiRoot(baseOverride || process.env.PLATFORM_API_URL);
  try {
    const body=['GET','HEAD','OPTIONS'].includes(method)?undefined:await request.arrayBuffer();
    // Hub attachments are validated by Django per file (currently 15 MiB).
    // Keep the proxy above that limit so a valid single attachment, including
    // multipart overhead, is not rejected before the shared backend runs.
    if(body && body.byteLength>32*1024*1024) return Response.json({detail:'Request too large.'},{status:413});
    const upstream=await fetch(`${base}/${path}${request.nextUrl.search}`,{method,headers,body,redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(20000)});
    const outgoing=new Headers({'cache-control':'private, no-store',vary:'Cookie, Authorization'});
    for(const name of ['content-type','content-disposition','retry-after','x-content-type-options','content-security-policy','accept-ranges','content-range']) { const value=upstream.headers.get(name); if(value) outgoing.set(name,value); }
    for(const cookie of upstream.headers.getSetCookie()) outgoing.append('set-cookie',cookie);
    return new Response(upstream.body,{status:upstream.status,headers:outgoing});
  } catch { return Response.json({detail:'The platform service is unavailable. Please try again.'},{status:503}); }
}
