import { app } from 'electron';
import electronUpdater from 'electron-updater';
import type { UpdateState } from '../shared/ipc.js';
import { UPDATE_URL } from './config.js';

const { autoUpdater } = electronUpdater;
const CHECK_MS = 4 * 60 * 60_000;
const FIRST_CHECK_MS = 10_000;

/** Looks for new versions, loads them in the background, and installs only when it is told to. */
export class Updates {
  private current: UpdateState;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly report: () => void,
    /** Lets the window close for good. macOS closes it before it says that the app quits. */
    private readonly prepareToQuit: () => void,
  ) {
    // Only an installed copy can be replaced, and only a build that knows from where.
    const url = app.isPackaged && autoUpdater.isUpdaterActive() ? UPDATE_URL : null;
    this.current = { status: url ? 'CURRENT' : 'UNAVAILABLE', version: null };
    if (!url) return;
    autoUpdater.setFeedURL({ provider: 'generic', url });
    autoUpdater.autoDownload = true;
    // Installed when the app ends anyway, or at once if the person asks for it.
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowDowngrade = false;
    autoUpdater.logger = null;
    autoUpdater
      .on('update-available', ({ version }) => {
        this.set({ status: 'LOADING', version });
      })
      .on('update-not-available', () => {
        this.set({ status: 'CURRENT', version: null });
      })
      .on('update-downloaded', ({ version }) => {
        this.set({ status: 'READY', version });
      })
      .on('error', (error) => {
        console.error('Updating failed:', error);
        // What was loaded before is still good.
        if (this.current.status !== 'READY') this.set({ status: 'FAILED', version: null });
      });
    setTimeout(() => {
      this.check();
    }, FIRST_CHECK_MS).unref();
    this.timer = setInterval(() => {
      this.check();
    }, CHECK_MS).unref();
    app.on('will-quit', () => {
      clearInterval(this.timer);
    });
  }

  get state(): UpdateState {
    return this.current;
  }

  check(): UpdateState {
    if (this.current.status === 'CURRENT' || this.current.status === 'FAILED') {
      this.set({ status: 'CHECKING', version: null });
      // Failures arrive through the `error` event as well, where they are reported.
      autoUpdater.checkForUpdates().catch(() => undefined);
    }
    return this.current;
  }

  /** Ends the app and starts the new version. */
  install(): void {
    if (this.current.status !== 'READY') return;
    this.prepareToQuit();
    autoUpdater.quitAndInstall(false, true);
  }

  private set(state: UpdateState): void {
    this.current = state;
    this.report();
  }
}
