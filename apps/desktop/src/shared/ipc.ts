/** The complete surface between the renderer and the main process. */

export interface AppInfo {
  version: string;
  platform: 'win32' | 'darwin' | 'linux';
  apiUrl: string;
}

export interface EclipseBridge {
  getAppInfo(): Promise<AppInfo>;
}

export const IpcChannel = {
  getAppInfo: 'app:get-info',
} as const;
