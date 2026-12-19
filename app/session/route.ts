import { NextRequest, NextResponse } from 'next/server';
import { signIn, signOut, sessionSeconds } from '../../lib/auth';

export async function POST(request: NextRequest) {
  const origin = request.headers.get('origin');
  if (!origin || origin === 'null') return new Response('Origin required', { status: 403 });
  // Next can normalize the internal URL to localhost even for a 127.0.0.1 request.
  const host = request.headers.get('host') || '';
  const loopback = /^(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?$/.test(host);
  const expected = process.env.VAULT_ORIGIN || (loopback ? 'http://' + host : '');
  if (origin !== expected || (!origin.startsWith('https://') && !['127.0.0.1','localhost','[::1]'].includes(new URL(origin).hostname)))
    return new Response('Origin mismatch', { status: 403 });
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded')
    return new Response(null, { status: 415 });
  const reader = request.body?.getReader();
  if (!reader) return new Response(null, { status: 400 });
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 1024) { await reader.cancel(); return new Response(null, { status: 413 }); }
    chunks.push(value);
  }
  const form = new URLSearchParams(Buffer.concat(chunks).toString());
  const logout = form.get('action') === 'logout';
  const response = new NextResponse(null, { status: 303, headers: { Location: logout ? '/login' : '/', 'Cache-Control': 'no-store' } });
  let token = '';
  if (logout) signOut(request.cookies.get('mv_session')?.value || '');
  else {
    const result = signIn(form.get('password') || '');
    if (result.status !== 200) {
      const messages = { 401: 'Invalid vault password.', 429: 'Too many attempts. Try again in one minute.',
        503: 'Initialize the vault password from the local terminal with npm run auth:init.' };
      return new Response(messages[result.status], { status: result.status, headers: { 'Cache-Control': 'no-store',
        ...(result.status === 429 ? { 'Retry-After': '60' } : {}) } });
    }
    token = result.token;
  }
  response.cookies.set('mv_session', token, { httpOnly: true, sameSite: 'strict', secure: origin.startsWith('https://'),
    path: '/', maxAge: logout ? 0 : sessionSeconds });
  return response;
}
