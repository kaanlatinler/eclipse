import { type Session, shell, type WebContents } from 'electron';
import { API_URL, APP_ORIGIN, MEDIA_URL, STORAGE_URL } from './config.js';

export function contentSecurityPolicy(): string {
  const api = new URL(API_URL);
  const socket = `${api.protocol === 'https:' ? 'wss:' : 'ws:'}//${api.host}`;
  // LiveKit asks over HTTP why it could not connect.
  const media = MEDIA_URL.replace(/^ws/, 'http');
  return [
    "default-src 'none'",
    "script-src 'self'",
    // React sets style attributes. Style sheets still have to come from the app.
    "style-src-elem 'self'",
    "style-src-attr 'unsafe-inline'",
    "font-src 'self'",
    // The small pictures of screens and windows come from the main process as data.
    `img-src 'self' data: ${STORAGE_URL}`,
    `connect-src 'self' ${api.origin} ${socket} ${MEDIA_URL} ${media} ${STORAGE_URL}`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
  ].join('; ');
}

/** Denies every browser permission. `allowMedia` adds the few that calls need. */
export function restrictPermissions(session: Session): void {
  session.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false);
  });
  session.setPermissionCheckHandler(() => false);
  session.setDevicePermissionHandler(() => false);
}

const EXTERNAL_PROTOCOLS = new Set(['https:', 'http:', 'mailto:']);

function openExternally(target: string): void {
  if (!URL.canParse(target)) return;
  const url = new URL(target);
  if (!EXTERNAL_PROTOCOLS.has(url.protocol)) return;
  shell.openExternal(url.href).catch((error: unknown) => {
    console.error('Could not open a link in the browser:', error);
  });
}

/** Keeps a page where it was loaded. Links go to the system browser. */
export function restrictNavigation(contents: WebContents): void {
  contents.setWindowOpenHandler(({ url }) => {
    openExternally(url);
    return { action: 'deny' };
  });
  contents.on('will-frame-navigate', (event) => {
    // Loading itself again is how the interface recovers.
    if (event.isMainFrame && event.url === contents.getURL()) return;
    event.preventDefault();
  });
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
}

/** True for the top frame of the app's own interface. */
export function isTrustedSender(frame: Electron.WebFrameMain | null, devUrl?: string): boolean {
  if (!frame || frame.parent) return false;
  return (
    frame.origin === APP_ORIGIN || (devUrl !== undefined && frame.origin === new URL(devUrl).origin)
  );
}
