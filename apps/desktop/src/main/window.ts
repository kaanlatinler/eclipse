import { join } from 'node:path';
import { app, BrowserWindow, dialog, screen } from 'electron';
import icon from '../../resources/icon.png?asset';
import { APP_ORIGIN } from './config.js';
import type { Preferences } from './preferences.js';

const SMALLEST = { width: 940, height: 600 };
const SAVE_AFTER_MS = 500;
/** A window that crashes again this soon after a restart would go on doing so. */
const CRASH_LOOP_MS = 30_000;

/** The one window of Eclipse. It remembers where it was, and can be put away without ending. */
export class MainWindow {
  private window: BrowserWindow | null = null;
  private quitting = false;
  private crashedAt = 0;
  /** It started out of sight, and has to be as large as it was once somebody sees it. */
  private maximizeLater = false;

  constructor(
    private readonly preferences: Preferences,
    private readonly devUrl: string | undefined,
    /** Whether something is left to bring the window back with. */
    private readonly canHide: () => boolean,
  ) {
    app.on('before-quit', () => {
      this.quitting = true;
    });
  }

  /** From now on closing the window is not putting it away. */
  prepareToQuit(): void {
    this.quitting = true;
  }

  /** Null while it is closed. */
  get contents(): Electron.WebContents | null {
    return this.window?.webContents ?? null;
  }

  setUnread(count: number, overlay: Electron.NativeImage): void {
    app.setBadgeCount(count);
    if (process.platform !== 'win32') return;
    this.window?.setOverlayIcon(count > 0 ? overlay : null, count > 0 ? `${count} unread` : '');
  }

  /** In front of everything else, from wherever it was. */
  show(): void {
    if (!this.window) {
      this.open();
      return;
    }
    if (this.window.isMinimized()) this.window.restore();
    this.window.show();
    this.window.focus();
  }

  open({ hidden = false } = {}): void {
    const { bounds, maximized } = this.preferences.all;
    const window = new BrowserWindow({
      width: 1280,
      height: 800,
      ...(bounds && isVisible(bounds) && bounds),
      minWidth: SMALLEST.width,
      minHeight: SMALLEST.height,
      show: false,
      backgroundColor: '#17161b',
      ...(process.platform === 'linux' && { icon }),
      webPreferences: {
        preload: join(import.meta.dirname, '../preload/index.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        devTools: !app.isPackaged,
      },
    });
    this.window = window;
    this.maximizeLater = hidden && maximized;
    window.once('show', () => {
      if (!this.maximizeLater) return;
      this.maximizeLater = false;
      window.maximize();
    });
    window.once('ready-to-show', () => {
      if (hidden) return;
      if (maximized) window.maximize();
      window.show();
    });
    this.remember(window);
    window.on('close', (event) => {
      if (this.quitting || !this.canHide()) return;
      event.preventDefault();
      window.hide();
    });
    window.on('closed', () => {
      this.window = null;
    });
    window.webContents.on('render-process-gone', (_event, { reason }) => {
      if (reason !== 'clean-exit') this.recover(window, reason);
    });
    window.loadURL(this.devUrl ?? `${APP_ORIGIN}/`).catch((error: unknown) => {
      console.error('Could not load the interface:', error);
    });
  }

  private remember(window: BrowserWindow): void {
    let timer: NodeJS.Timeout | undefined;
    const save = () => {
      clearTimeout(timer);
      if (window.isDestroyed() || window.isMinimized() || window.isFullScreen()) return;
      this.preferences.change({
        bounds: window.getNormalBounds(),
        maximized: this.maximizeLater || window.isMaximized(),
      });
    };
    const saveSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(save, SAVE_AFTER_MS);
    };
    window.on('resize', saveSoon);
    window.on('move', saveSoon);
    window.on('close', save);
  }

  /** The interface ended by itself. It starts again, once. */
  private recover(window: BrowserWindow, reason: string): void {
    console.error('The interface ended:', reason);
    const again = Date.now() - this.crashedAt < CRASH_LOOP_MS;
    this.crashedAt = Date.now();
    if (!again) {
      window.reload();
      return;
    }
    // The question belongs to the window, and nobody could answer it out of sight.
    this.show();
    const choice = dialog.showMessageBoxSync(window, {
      type: 'error',
      title: 'Eclipse',
      message: 'Eclipse keeps stopping.',
      detail: 'You can try once more, or quit and start it later.',
      buttons: ['Try again', 'Quit'],
      cancelId: 1,
    });
    if (choice === 0) window.reload();
    else app.quit();
  }
}

/** Enough of it to be taken hold of. The screen it was on may be gone. */
function isVisible(bounds: Electron.Rectangle): boolean {
  return screen.getAllDisplays().some(({ workArea }) => {
    const width =
      Math.min(bounds.x + bounds.width, workArea.x + workArea.width) -
      Math.max(bounds.x, workArea.x);
    const top = bounds.y - workArea.y;
    return width >= 200 && top >= 0 && top <= workArea.height - 100;
  });
}
