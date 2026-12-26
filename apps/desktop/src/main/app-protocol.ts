import { join, relative, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { net, protocol, type Session } from 'electron';
import { APP_ORIGIN } from './config.js';
import { contentSecurityPolicy } from './security.js';

/** Has to run before the app is ready. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
}

/** The file a request may read, or null when it points outside `root`. */
export function resolveAsset(root: string, requestUrl: string): string | null {
  const url = new URL(requestUrl);
  if (`${url.protocol}//${url.host}` !== APP_ORIGIN) return null;
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    // Malformed percent-encoding names no file.
    return null;
  }
  const file = join(root, path === '/' ? 'index.html' : path);
  const inside = relative(root, file);
  return inside === '' || inside.startsWith('..') || isAbsolute(inside) ? null : file;
}

/** Serves the built interface from `root` on `app://eclipse`. */
export function serveApp(session: Session, root: string): void {
  session.protocol.handle('app', async (request) => {
    const file = request.method === 'GET' ? resolveAsset(root, request.url) : null;
    if (!file) return new Response(null, { status: 404 });
    let asset: Response;
    try {
      asset = await net.fetch(pathToFileURL(file).href);
    } catch (error) {
      console.error(`Missing app asset ${file}:`, error);
      return new Response(null, { status: 404 });
    }
    const headers = new Headers(asset.headers);
    headers.set('Content-Security-Policy', contentSecurityPolicy());
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(asset.body, { status: asset.status, headers });
  });
}
