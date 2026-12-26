import { app, ipcMain } from 'electron';
import { type AppInfo, IpcChannel } from '../shared/ipc.js';
import { API_URL } from './config.js';
import { isTrustedSender } from './security.js';

/** Registers a handler that only the app's own interface can reach. */
function handle<Result>(
  channel: string,
  devUrl: string | undefined,
  handler: () => Result | Promise<Result>,
): void {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    if (!isTrustedSender(event.senderFrame, devUrl)) throw new Error('Untrusted sender');
    if (args.length > 0) throw new Error('Unexpected arguments');
    return handler();
  });
}

export function registerIpc(devUrl: string | undefined): void {
  handle(IpcChannel.getAppInfo, devUrl, (): AppInfo => ({
    version: app.getVersion(),
    platform: process.platform as AppInfo['platform'],
    apiUrl: API_URL,
  }));
}
