import { app, globalShortcut, type NativeImage, nativeImage, type Tray } from 'electron';
import unread from '../../resources/unread.png?asset';
import {
  type ChangeDesktopSettings,
  type DesktopSettings,
  invitationIn,
} from '../shared/desktop.js';
import { INVITATION_ARRIVED, MUTE_PRESSED } from '../shared/ipc.js';
import type { Preferences } from './preferences.js';
import { startAtLogin, startsAtLogin } from './start-at-login.js';
import { createTray } from './tray.js';
import type { MainWindow } from './window.js';

/** What connects Eclipse to the desktop around it: tray, shortcut, links, the number of news. */
export class Desktop {
  private tray: Tray | null = null;
  private invitation: string | null = null;
  private readonly unreadIcon: NativeImage = nativeImage.createFromPath(unread);

  constructor(
    private readonly preferences: Preferences,
    private readonly window: MainWindow,
  ) {
    this.tray = createTray(() => {
      this.window.show();
    });
    const { muteShortcut } = preferences.all;
    if (muteShortcut && !this.listen(muteShortcut)) {
      console.warn('Another program uses the shortcut for muting');
    }
    app.on('will-quit', () => {
      globalShortcut.unregisterAll();
      this.tray?.destroy();
      this.tray = null;
    });
  }

  get settings(): DesktopSettings {
    const { keepRunning, muteShortcut } = this.preferences.all;
    return { keepRunning, muteShortcut, startAtLogin: startsAtLogin() };
  }

  /** A shortcut that another program has is not taken. The answer shows what is true now. */
  change({ startAtLogin: atLogin, ...change }: ChangeDesktopSettings): DesktopSettings {
    if (atLogin !== undefined) startAtLogin(atLogin);
    const { muteShortcut } = change;
    const before = this.preferences.all.muteShortcut;
    if (muteShortcut !== undefined && muteShortcut !== before) {
      if (before) globalShortcut.unregister(before);
      if (muteShortcut && !this.listen(muteShortcut)) {
        if (before) this.listen(before);
        delete change.muteShortcut;
      }
    }
    this.preferences.change(change);
    return this.settings;
  }

  private listen(shortcut: string): boolean {
    try {
      return globalShortcut.register(shortcut, () => {
        this.window.contents?.send(MUTE_PRESSED);
      });
    } catch (error) {
      // Electron throws for a key it has no name for.
      console.warn('Not a shortcut:', error);
      return false;
    }
  }

  setUnread(count: number): void {
    this.window.setUnread(count, this.unreadIcon);
    this.tray?.setToolTip(count > 0 ? `Eclipse, ${count} unread` : 'Eclipse');
  }

  /** Remembers the invitation of a link until the interface asks for it. It joins nothing. */
  openLink(links: readonly string[]): void {
    for (const link of links) {
      const code = invitationIn(link);
      if (!code) continue;
      this.invitation = code;
      this.window.contents?.send(INVITATION_ARRIVED);
    }
  }

  takeInvitation(): string | null {
    const code = this.invitation;
    this.invitation = null;
    return code;
  }
}
