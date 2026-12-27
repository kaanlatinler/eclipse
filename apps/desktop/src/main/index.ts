import { hostname } from 'node:os';
import { join } from 'node:path';
import { app, crashReporter, Menu, net, session } from 'electron';
import { registerAppScheme, serveApp } from './app-protocol.js';
import { Auth } from './auth.js';
import { API_URL } from './config.js';
import { Desktop } from './desktop.js';
import { registerIpc } from './ipc.js';
import { allowMedia } from './media.js';
import { Preferences } from './preferences.js';
import { restrictNavigation, restrictPermissions } from './security.js';
import { SessionStore } from './session-store.js';
import { refreshStartAtLogin, startedAtLogin } from './start-at-login.js';
import { systemCipher } from './system-cipher.js';
import { MainWindow } from './window.js';
import { UPDATE_CHANGED } from '../shared/ipc.js';
import { Updates } from './updates.js';
import { LINK_PROTOCOL } from '../shared/desktop.js';

// Only a development run may load the interface from a server.
const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];

let desktop: Desktop | null = null;
let mainWindow: MainWindow | null = null;
/** Links that arrived before the app was ready. */
const earlyLinks: string[] = [];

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
  const preferences = new Preferences(join(app.getPath('userData'), 'preferences.json'), {
    // A Linux desktop may show no tray. There the person has to choose this.
    keepRunning: process.platform !== 'linux',
    muteShortcut: null,
    bounds: null,
    maximized: false,
  });
  const window = new MainWindow(preferences, devUrl, () => preferences.all.keepRunning);
  mainWindow = window;
  desktop = new Desktop(preferences, window);
  desktop.openLink([...earlyLinks, ...process.argv]);
  if (app.isPackaged) app.setAsDefaultProtocolClient(LINK_PROTOCOL);
  const updates = new Updates(
    () => {
      window.contents?.send(UPDATE_CHANGED);
    },
    () => {
      window.prepareToQuit();
    },
  );
  refreshStartAtLogin();
  registerIpc({ auth, desktop, updates, staysSignedIn: () => store.persists(), devUrl });
  window.open({ hidden: startedAtLogin() });
  app.on('activate', () => {
    window.show();
  });
}

// Reports stay on this computer, in the folder of the app.
crashReporter.start({ uploadToServer: false });
app.enableSandbox();
registerAppScheme();

if (app.requestSingleInstanceLock()) {
  app.on('web-contents-created', (_event, contents) => {
    restrictNavigation(contents);
  });
  app.on('second-instance', (_event, args) => {
    desktop?.openLink(args);
    mainWindow?.show();
  });
  // How macOS hands over links.
  app.on('open-url', (event, link) => {
    event.preventDefault();
    if (desktop) desktop.openLink([link]);
    else earlyLinks.push(link);
    mainWindow?.show();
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
