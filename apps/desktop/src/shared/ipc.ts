import type { Credentials, SelfUser } from '@eclipse/shared';
import type { ApiResult } from './call-api.js';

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
  /** Saves an attached file. Takes only signed URLs of our own storage. */
  saveFile(url: string): Promise<void>;
}

export const IpcChannel = {
  getAppInfo: 'app:get-info',
  signIn: 'auth:sign-in',
  signOut: 'auth:sign-out',
  getAccessToken: 'auth:get-access-token',
  saveFile: 'files:save',
  getIdleSeconds: 'app:get-idle-seconds',
  showNotification: 'notifications:show',
} as const;

/** The only message that the main process sends by itself. */
export const NOTIFICATION_CLICKED = 'notifications:clicked';
