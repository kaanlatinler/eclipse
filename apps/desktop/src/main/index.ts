import { hostname } from 'node:os';
import { join } from 'node:path';
import { app, BrowserWindow, Menu, net, session } from 'electron';
import { registerAppScheme, serveApp } from './app-protocol.js';
import { Auth } from './auth.js';
import { API_URL, APP_ORIGIN } from './config.js';
import { registerIpc } from './ipc.js';
import { allowMedia } from './media.js';
import { restrictNavigation, restrictPermissions } from './security.js';
import { SessionStore } from './session-store.js';
import { systemCipher } from './system-cipher.js';

// Only a development run may load the interface from a server.
const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];

let mainWindow: BrowserWindow | null = null;

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 940,
    minHeight: 600,
    show: false,
    backgroundColor: '#17161b',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: !app.isPackaged,
    },
  });
  mainWindow = window;
  window.once('ready-to-show', () => {
    window.show();
  });
  window.on('closed', () => {
    mainWindow = null;
  });
  window.loadURL(devUrl ?? `${APP_ORIGIN}/`).catch((error: unknown) => {
    console.error('Could not load the interface:', error);
  });
}

function start(): void {
  // macOS needs its menu for the standard shortcuts. Elsewhere it only shows Electron's defaults.
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
  restrictPermissions(session.defaultSession);
  allowMedia(session.defaultSession, devUrl);
  serveApp(session.defaultSession, join(import.meta.dirname, '../renderer'));
  const store = new SessionStore(join(app.getPath('userData'), 'session'), API_URL, systemCipher);
  const auth = new Auth({
    apiUrl: API_URL,
    fetcher: (input, init) => net.fetch(input as string, init),
    store,
    deviceFile: join(app.getPath('userData'), 'device-id'),
    device: {
      name: hostname().slice(0, 100) || 'Unnamed computer',
      platform: process.platform,
      appVersion: app.getVersion(),
    },
  });
  registerIpc({ auth, staysSignedIn: () => store.persists(), devUrl });
  createWindow();
  app.on('activate', () => {
    if (!mainWindow) createWindow();
  });
}

app.enableSandbox();
registerAppScheme();

if (app.requestSingleInstanceLock()) {
  app.on('web-contents-created', (_event, contents) => {
    restrictNavigation(contents);
  });
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  // Not a top-level await: Electron emits `ready` only after this module has finished.
  app
    .whenReady()
    .then(start)
    .catch((error: unknown) => {
      console.error('Eclipse could not start:', error);
      app.exit(1);
    });
} else {
  app.quit();
}
