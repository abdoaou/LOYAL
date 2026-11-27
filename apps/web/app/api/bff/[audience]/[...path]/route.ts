import { NextRequest, NextResponse } from 'next/server';

const API = process.env.API_URL ?? 'http://localhost:4000';

type CookieNames = { access: string; refresh: string; selection: string };

const COOKIES: Record<'staff' | 'customer' | 'admin', CookieNames> = {
  staff: { access: 'la_staff', refresh: 'la_staff_refresh', selection: 'la_staff_select' },
  customer: { access: 'la_customer', refresh: 'la_customer_refresh', selection: 'la_customer_select' },
  admin: { access: 'la_admin', refresh: 'la_admin_refresh', selection: 'la_admin_select' },
};

type Audience = 'staff' | 'customer' | 'admin' | 'public';

function cookie(name: string, value: string, maxAge: number) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${name}=${encodeURIComponent(value)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function readCookie(header: string | null, name: string) {
  const match = header?.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

async function proxy(request: NextRequest, audience: Audience, path: string[]) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    const origin = request.headers.get('origin');
    if (origin && origin !== request.nextUrl.origin) {
      return NextResponse.json({ error: { code: 'forbidden', message: 'Cross-origin request blocked.' } }, { status: 403 });
    }
  }
  const names = audience === 'public' ? null : COOKIES[audience];
  const jar = request.headers.get('cookie');
  const target = path.join('/');
  const incoming = await request.text();
  let body = incoming;
  if (names && target === 'auth/select-business' && incoming) {
    const parsed = JSON.parse(incoming) as Record<string, unknown>;
    parsed.selectionToken = readCookie(jar, names.selection);
    body = JSON.stringify(parsed);
  }
  if (names && target === 'auth/logout') {
    body = JSON.stringify({ refreshToken: readCookie(jar, names.refresh) });
  }
  const headers = new Headers();
  if (names && target === 'auth/logout') headers.set('content-type', 'application/json');
  else if (request.headers.get('content-type')) headers.set('content-type', request.headers.get('content-type')!);
  if (names && target !== 'auth/login' && target !== 'auth/register' && target !== 'auth/admin/login' && target !== 'auth/customer/exchange') {
    const access = readCookie(jar, names.access);
    if (access) headers.set('authorization', `Bearer ${access}`);
  }
  if (target === 'webhooks/whatsapp') headers.set('x-hub-signature-256', request.headers.get('x-hub-signature-256') ?? '');

  const response = await fetch(`${API}/api/v1/${target}${request.nextUrl.search}`, {
    method: request.method,
    headers,
    body: ['GET', 'HEAD'].includes(request.method) ? undefined : body,
  });
  if (response.status === 401 && names && !target.startsWith('auth/')) {
    const refresh = readCookie(jar, names.refresh);
    if (refresh) {
      const renewed = await fetch(`${API}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: refresh }),
      });
      if (renewed.ok) {
        const tokens = (await renewed.json()) as { accessToken: string; refreshToken: string };
        headers.set('authorization', `Bearer ${tokens.accessToken}`);
        const retried = await fetch(`${API}/api/v1/${target}${request.nextUrl.search}`, {
          method: request.method,
          headers,
          body: ['GET', 'HEAD'].includes(request.method) ? undefined : body,
        });
        return finish(retried, names, tokens);
      }
    }
  }
  return finish(response, names, null);
}

async function finish(
  response: Response,
  names: CookieNames | null,
  rotated: { accessToken: string; refreshToken: string } | null,
) {
  const type = response.headers.get('content-type') ?? 'application/json';
  const payload = await response.arrayBuffer();
  const outgoing = new NextResponse(payload, { status: response.status, headers: { 'content-type': type } });
  if (rotated && names) {
    outgoing.headers.append('set-cookie', cookie(names.access, rotated.accessToken, 60 * 15));
    outgoing.headers.append('set-cookie', cookie(names.refresh, rotated.refreshToken, 60 * 60 * 24 * 30));
  }
  if (names && response.ok && response.url.endsWith('/auth/logout')) {
    outgoing.headers.append('set-cookie', cookie(names.access, '', 0));
    outgoing.headers.append('set-cookie', cookie(names.refresh, '', 0));
  }
  if (!names || !type.includes('application/json')) return outgoing;
  const data = JSON.parse(Buffer.from(payload).toString('utf8') || 'null') as Record<string, unknown> | null;
  if (!data) return outgoing;
  if (typeof data.accessToken === 'string' && typeof data.refreshToken === 'string') {
    outgoing.headers.append('set-cookie', cookie(names.access, data.accessToken, 60 * 15));
    outgoing.headers.append('set-cookie', cookie(names.refresh, data.refreshToken, 60 * 60 * 24 * 30));
    delete data.accessToken;
    delete data.refreshToken;
    return NextResponse.json(data, { status: response.status, headers: outgoing.headers });
  }
  if (typeof data.selectionToken === 'string') {
    outgoing.headers.append('set-cookie', cookie(names.selection, data.selectionToken, 60 * 5));
    delete data.selectionToken;
    return NextResponse.json(data, { status: response.status, headers: outgoing.headers });
  }
  return outgoing;
}

type Context = { params: Promise<{ audience: string; path: string[] }> };

async function handle(request: NextRequest, context: Context) {
  const { audience, path } = await context.params;
  if (audience !== 'public' && !(audience in COOKIES)) return NextResponse.json({ error: { code: 'not_found', message: 'Unknown audience.' } }, { status: 404 });
  try {
    return await proxy(request, audience as Audience, path);
  } catch {
    return NextResponse.json({ error: { code: 'upstream_unavailable', message: 'The API is not reachable.' } }, { status: 502 });
  }
}

export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const PUT = handle;
export const DELETE = handle;
