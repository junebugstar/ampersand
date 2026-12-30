import express from 'express';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Request, Response } from 'express';

const fallbackLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per window
  standardHeaders: true,
  legacyHeaders: false,
}); 
const fetchLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
});
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_CONTENT_TYPES = [
  'text/html',
  'application/xhtml+xml',
  'text/plain',
  'text/markdown',
];

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local & metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true; // 192.0.0.0/24 & TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a === 198 && b === 51 && parts[2] === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && parts[2] === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase().split('%')[0];
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // fc00::/7 ULA
  if (
    normalized.startsWith('fe8') ||
    normalized.startsWith('fe9') ||
    normalized.startsWith('fea') ||
    normalized.startsWith('feb')
  ) {
    return true; // fe80::/10 link-local
  }
  if (normalized.startsWith('ff')) return true; // multicast
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice('::ffff:'.length);
    if (net.isIPv4(mapped)) {
      return isPrivateIPv4(mapped);
    }
    const hexParts = mapped.split(':');
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
        return isPrivateIPv4(ipv4);
      }
    }
    return true;
  }
  if (normalized.startsWith('64:ff9b:')) {
    const last = normalized.split(':').pop() || '';
    if (net.isIPv4(last)) return isPrivateIPv4(last);
    return true;
  }
  return false;
}

function isBlockedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateIPv4(ip);
  if (version === 6) return isPrivateIPv6(ip);
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, '');
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal' ||
    lower === 'metadata'
  ) {
    return true;
  }
  return false;
}

interface ResolvedTarget {
  url: URL;
  address: string;
  family: 4 | 6;
}

async function validateAndResolveUrl(rawUrl: string): Promise<ResolvedTarget> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Please enter a valid web address starting with https:// or http://.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// web addresses are supported.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Web addresses containing embedded credentials are not supported.');
  }

  const hostname = parsed.hostname;
  if (!hostname || isBlockedHostname(hostname)) {
    throw new Error('Local and private network addresses cannot be fetched.');
  }

  const cleanHost = hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;

  const ipVersion = net.isIP(cleanHost);
  if (ipVersion === 4 || ipVersion === 6) {
    if (isBlockedIp(cleanHost)) {
      throw new Error('Local and private network addresses cannot be fetched.');
    }
    return { url: parsed, address: cleanHost, family: ipVersion };
  }

  let results: Array<{ address: string; family: number }>;
  try {
    results = await dns.lookup(cleanHost, { all: true, verbatim: true });
  } catch {
    throw new Error('Could not locate that website. Check the address or paste the page HTML instead.');
  }

  if (!results.length) {
    throw new Error('Could not locate that website. Check the address or paste the page HTML instead.');
  }

  for (const record of results) {
    if (isBlockedIp(record.address)) {
      throw new Error('This address resolves to a restricted network and cannot be fetched.');
    }
  }

  const chosen = results[0];
  return {
    url: parsed,
    address: chosen.address,
    family: chosen.family === 6 ? 6 : 4,
  };
}

interface FetchResult {
  html: string;
  finalUrl: string;
  contentType: string;
}

function fetchPinned(target: ResolvedTarget): Promise<{
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}> {
  return new Promise((resolve, reject) => {
    const isHttps = target.url.protocol === 'https:';
    const transport = isHttps ? https : http;
    const defaultPort = isHttps ? 443 : 80;
    const port = target.url.port ? Number(target.url.port) : defaultPort;

    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      reject(new Error('Invalid port in web address.'));
      return;
    }

    const reqPath = `${target.url.pathname || '/'}${target.url.search || ''}`;
    const hostHeader = target.url.port ? `${target.url.hostname}:${target.url.port}` : target.url.hostname;

    const req = transport.request(
      {
        hostname: target.address,
        port,
        path: reqPath,
        method: 'GET',
        family: target.family,
        servername: isHttps ? target.url.hostname : undefined,
        timeout: REQUEST_TIMEOUT_MS,
        headers: {
          Host: hostHeader,
          'User-Agent': 'ampersand/1.0 (Local Reader)',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1',
          'Accept-Language': 'en-US,en;q=0.8',
          'Cache-Control': 'no-cache',
          DNT: '1',
        },
      },
      (res) => {
        const statusCode = res.statusCode ?? 0;
        if (statusCode >= 300 && statusCode < 400 && res.headers.location) {
          res.resume();
          resolve({ statusCode, headers: res.headers, body: '' });
          return;
        }

        const rawType = String(res.headers['content-type'] || '').toLowerCase();
        const mimeType = rawType.split(';')[0].trim();
        if (mimeType && !ALLOWED_CONTENT_TYPES.includes(mimeType)) {
          res.resume();
          reject(new Error(`Unsupported page format (${mimeType}). Try pasting the article text directly.`));
          return;
        }

        let totalBytes = 0;
        const chunks: Buffer[] = [];

        res.on('data', (chunk: Buffer) => {
          totalBytes += chunk.length;
          if (totalBytes > MAX_RESPONSE_BYTES) {
            req.destroy();
            reject(new Error('This page is larger than 5 MB. Copy and paste the article content instead.'));
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          const buffer = Buffer.concat(chunks);
          resolve({
            statusCode,
            headers: res.headers,
            body: buffer.toString('utf8'),
          });
        });

        res.on('error', () => {
          reject(new Error('Connection interrupted while downloading the page.'));
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      reject(new Error('The website took too long to respond. Try pasting the page HTML instead.'));
    });

    req.on('error', (err) => {
      reject(new Error(err.message || 'Unable to connect to that website.'));
    });

    req.end();
  });
}

async function fetchPublicPage(initialUrl: string): Promise<FetchResult> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const resolved = await validateAndResolveUrl(currentUrl);
    const response = await fetchPinned(resolved);

    if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
      if (hop === MAX_REDIRECTS) {
        throw new Error('This page redirected too many times.');
      }
      currentUrl = new URL(response.headers.location, resolved.url).toString();
      continue;
    }

    if (response.statusCode >= 400) {
      throw new Error(
        `The website returned status ${response.statusCode}. Some sites block automated readers—you can copy and paste the page HTML instead.`
      );
    }

    const contentType = String(response.headers['content-type'] || 'text/html').split(';')[0].trim().toLowerCase();
    return {
      html: response.body,
      finalUrl: resolved.url.toString(),
      contentType,
    };
  }

  throw new Error('Unable to load the requested page.');
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  // Stateless local URL fetch endpoint — no logging, no cookies, no storage
app.post('/api/fetch', fetchLimiter, async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Please enter a web address to fetch.' });
      return;
    }

    if (rawUrl.length > 2048) {
      res.status(400).json({ error: 'That web address is too long.' });
      return;
    }

    try {
      const hasExplicitScheme =
        /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(rawUrl) ||
        /^(javascript|vbscript|data|file|about|blob):/i.test(rawUrl);
      const normalized = hasExplicitScheme ? rawUrl : `https://${rawUrl}`;
      const result = await fetchPublicPage(normalized);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to fetch that page.';
      res.status(422).json({ error: message });
    }
  });

  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    // HMR is disabled in this environment; serve an HMR-free /@vite/client module
    // before Vite middlewares so Vite 8 does not attempt failing WebSocket calls to port 24678.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (!url.startsWith('.') && !url.startsWith('/')) return url;
  const [pathnameAndQuery, hash] = url.split('#');
  const [pathname, search] = pathnameAndQuery.split('?');
  const nextSearch = search ? queryToInject + '&' + search : queryToInject;
  return pathname + '?' + nextSearch + (hash ? '#' + hash : '');
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
        if (req.method === 'GET' && !req.path.startsWith('/api/')) {
          res.sendFile(path.join(distPath, 'index.html'));
        } else {
          next();
        }
      });
      app.use(fallbackLimiter, (req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api/')) {
    res.sendFile(path.join(distPath, 'index.html'));
  } else {
    next();
  }
});
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ampersand running on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start ampersand:', err);
  process.exit(1);
});
