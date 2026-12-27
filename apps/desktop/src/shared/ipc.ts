import type { Credentials, SelfUser } from '@eclipse/shared';
import type { ApiResult } from './call-api.js';
import type { ChangeDesktopSettings, DesktopSettings } from './desktop.js';

/** The complete surface between the renderer and the main process. */

export interface AppInfo {
  version: string;
  platform: 'win32' | 'darwin' | 'linux';
  apiUrl: string;
  /** False when this computer has no secure place for the session, so it ends with the app. */
  staysSignedIn: boolean;
}

export interface DesktopNotification {
  id: string;
  title: string;
  body: string;
  silent: boolean;
}

export interface UpdateState {
  /** `UNAVAILABLE` for a copy that is not installed, or was built without a place for updates. */
  status: 'UNAVAILABLE' | 'CURRENT' | 'CHECKING' | 'LOADING' | 'READY' | 'FAILED';
  /** The new one, once it is known. */
  version: string | null;
}

/** Something that can be shared in a call. */
export interface ScreenSource {
  id: string;
  name: string;
  kind: 'SCREEN' | 'WINDOW';
  /** A small picture, as a data URL. */
  thumbnail: string | null;
}

export interface EclipseBridge {
  getAppInfo(): Promise<AppInfo>;
  /** The refresh token stays in the main process. */
  signIn(credentials: Credentials): Promise<ApiResult<SelfUser>>;
  signOut(): Promise<void>;
  /** A token that is valid now, or null when nobody is signed in. */
  getAccessToken(options?: { renew: boolean }): Promise<ApiResult<string | null>>;
  /** Since the last use of keyboard or mouse, in any program. */
  getIdleSeconds(): Promise<number>;
  /** Shows a notification of the operating system. */
  showNotification(notification: DesktopNotification): Promise<void>;
  /** Calls back with the ID of a notification that was clicked. The window is in front by then. */
  onNotificationClick(callback: (id: string) => void): void;
  getDesktopSettings(): Promise<DesktopSettings>;
  /** Returns what is true afterwards. A shortcut that another program has stays as it was. */
  changeDesktopSettings(change: ChangeDesktopSettings): Promise<DesktopSettings>;
  /** The number on the icon of the app. */
  setUnread(count: number): Promise<void>;
  /** The code of an invitation link that was opened, once. */
  takeInvitation(): Promise<string | null>;
  /** Calls back when there is one to take. */
  onInvitation(callback: () => void): void;
  /** Calls back when the shortcut for muting was pressed, in any program. */
  onMutePressed(callback: () => void): void;
  getUpdateState(): Promise<UpdateState>;
  checkForUpdates(): Promise<UpdateState>;
  /** Restarts with the version that is ready. Does nothing if none is. */
  installUpdate(): Promise<void>;
  /** Calls back when the state has changed. */
  onUpdateChanged(callback: () => void): void;
  /** What can be shared now. Each call replaces what was on offer before. */
  listScreens(): Promise<ScreenSource[]>;
  /** Allows one capture of something on offer. False if it no longer is. */
  chooseScreen(id: string): Promise<boolean>;
  /** Saves an attached file. Takes only signed URLs of our own storage. */
  saveFile(url: string): Promise<void>;
}

export const IpcChannel = {
  getAppInfo: 'app:get-info',
  signIn: 'auth:sign-in',
  signOut: 'auth:sign-out',
  getAccessToken: 'auth:get-access-token',
  saveFile: 'files:save',
  listScreens: 'media:list-screens',
  chooseScreen: 'media:choose-screen',
  getIdleSeconds: 'app:get-idle-seconds',
  showNotification: 'notifications:show',
  getDesktopSettings: 'desktop:get-settings',
  changeDesktopSettings: 'desktop:change-settings',
  setUnread: 'desktop:set-unread',
  takeInvitation: 'desktop:take-invitation',
  getUpdateState: 'updates:get-state',
  checkForUpdates: 'updates:check',
  installUpdate: 'updates:install',
} as const;

/** What the main process sends by itself. */
export const NOTIFICATION_CLICKED = 'notifications:clicked';
export const INVITATION_ARRIVED = 'desktop:invitation-arrived';
export const UPDATE_CHANGED = 'updates:changed';
export const MUTE_PRESSED = 'desktop:mute-pressed';
