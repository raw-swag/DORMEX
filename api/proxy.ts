import type { IncomingMessage, ServerResponse } from 'http';

const KNOWN_PRODUCTION_HOSTS = [
  'dormex-api.onrender.com',
  'dormex-api-staging.onrender.com',
  'dormex-api-s4qq.onrender.com',
  'dormex.sit.ac.in',
  'dormex-api.sit.ac.in',
];

const ALLOWED_PRODUCTION_HOSTS = [
  'dormex-api-staging.onrender.com',
];

export function resolveProxyTarget(env: Record<string, string | undefined>): string {
  const vercelEnv = (env.VERCEL_ENV || '').trim().toLowerCase();
  const appEnv = (env.VITE_APP_ENV || '').trim().toLowerCase();

  if (vercelEnv === 'preview' || appEnv === 'staging') {
    const raw = (env.STAGING_API_BASE_URL || env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
    if (!raw) {
      throw new Error('STAGING_PROXY_CONFIG_ERROR: Missing staging API base URL');
    }
    const parsed = new URL(raw);
    if (KNOWN_PRODUCTION_HOSTS.includes(parsed.hostname.toLowerCase())) {
      throw new Error(`STAGING_ISOLATION_VIOLATION: Refusing to proxy staging traffic to production host ${parsed.hostname}`);
    }
    return raw;
  }

  if (vercelEnv === 'production' || appEnv === 'production') {
    const raw = (env.PRODUCTION_API_BASE_URL || '').trim().replace(/\/+$/, '');
    if (!raw) {
      throw new Error('PRODUCTION_PROXY_CONFIG_ERROR: Missing PRODUCTION_API_BASE_URL');
    }
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      throw new Error('PRODUCTION_PROXY_CONFIG_ERROR: Invalid PRODUCTION_API_BASE_URL');
    }
    if (parsed.protocol !== 'https:') {
      throw new Error('PRODUCTION_PROXY_CONFIG_ERROR: PRODUCTION_API_BASE_URL must use HTTPS');
    }
    if (!ALLOWED_PRODUCTION_HOSTS.includes(parsed.hostname.toLowerCase())) {
      throw new Error(`PRODUCTION_PROXY_CONFIG_ERROR: Disallowed production API host ${parsed.hostname}`);
    }
    return raw;
  }

  throw new Error('PROXY_CONFIG_ERROR: Unrecognized deployment environment');
}

export function rewriteSetCookieForProxy(cookieHeader: string): string {
  // Strip any Domain=... attribute so the cookie becomes a host-only first-party cookie
  // for the Vercel frontend origin, while preserving HttpOnly, Secure, Path, and SameSite.
  return cookieHeader.replace(/;\s*Domain=[^;]*/gi, '');
}

export function resolveUpstreamPath(proxyPath: string | null, query: string, fallbackPath?: string): string | null {
  if (!proxyPath && !fallbackPath) return null;

  const isFallback = proxyPath === null;
  const cleanPath = (proxyPath ?? fallbackPath ?? '').replace(/^\/+/, '');
  const suffix = query ? `?${query}` : '';
  if (!isFallback && (cleanPath === 'health' || cleanPath === 'readyz')) {
    return `/${cleanPath}${suffix}`;
  }

  if (
    !cleanPath ||
    (isFallback && cleanPath !== 'api' && !cleanPath.startsWith('api/')) ||
    cleanPath.includes('\\') ||
    cleanPath.split('/').some((segment) => {
      try {
        const decoded = decodeURIComponent(segment);
        return !segment || decoded === '.' || decoded === '..' || decoded.includes('/') || decoded.includes('\\');
      } catch {
        return true;
      }
    })
  ) {
    return null;
  }

  return isFallback ? `/${cleanPath}${suffix}` : `/api/${cleanPath}${suffix}`;
}

async function readRequestBody(req: IncomingMessage): Promise<Buffer | undefined> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  let targetBase: string;
  try {
    targetBase = resolveProxyTarget(process.env);
  } catch (err: any) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: err?.message || 'Proxy configuration error' }));
    return;
  }

  const rawUrl = req.url || '/api';
  const parsedReqUrl = new URL(rawUrl, 'http://localhost');
  const proxyPath = parsedReqUrl.searchParams.get('__proxy_path');
  parsedReqUrl.searchParams.delete('__proxy_path');
  const upstreamPath = resolveUpstreamPath(proxyPath, parsedReqUrl.searchParams.toString(), parsedReqUrl.pathname);
  if (!upstreamPath) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'INVALID_PROXY_PATH' }));
    return;
  }
  const upstreamUrl = `${targetBase}${upstreamPath}`;

  const headers: Record<string, string> = {};
  const forwardHeaderNames = ['content-type', 'cookie', 'authorization', 'origin', 'referer', 'accept', 'user-agent', 'x-forwarded-for'];
  for (const name of forwardHeaderNames) {
    const val = req.headers[name];
    if (typeof val === 'string' && val.length > 0) {
      headers[name] = val;
    } else if (Array.isArray(val) && val.length > 0) {
      headers[name] = val.join('; ');
    }
  }

  try {
    const body = await readRequestBody(req);
    const upstreamRes = await fetch(upstreamUrl, {
      method: req.method || 'GET',
      headers,
      body: body ? new Uint8Array(body) : undefined,
      redirect: 'manual',
    });

    res.statusCode = upstreamRes.status;

    const contentType = upstreamRes.headers.get('content-type');
    if (contentType) {
      res.setHeader('Content-Type', contentType);
    }

    const setCookies =
      typeof (upstreamRes.headers as any).getSetCookie === 'function'
        ? (upstreamRes.headers as any).getSetCookie() as string[]
        : upstreamRes.headers.get('set-cookie')
          ? [upstreamRes.headers.get('set-cookie') as string]
          : [];

    if (setCookies.length > 0) {
      res.setHeader('Set-Cookie', setCookies.map(rewriteSetCookieForProxy));
    }

    const arrayBuf = await upstreamRes.arrayBuffer();
    res.end(Buffer.from(arrayBuf));
  } catch (err: any) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'UPSTREAM_PROXY_ERROR: Failed to reach backend service' }));
  }
}
