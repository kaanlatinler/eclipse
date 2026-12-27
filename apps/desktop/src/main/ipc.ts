import { app, ipcMain, type WebContents } from 'electron';
import { credentialsSchema } from '@eclipse/shared';
import { z } from 'zod';
import { type EclipseBridge, IpcChannel } from '../shared/ipc.js';
import type { Auth } from './auth.js';
import { API_URL, STORAGE_ORIGIN } from './config.js';
import { isTrustedSender } from './security.js';

const storageUrl = z.url().refine((url) => new URL(url).origin === STORAGE_ORIGIN);

export interface IpcOptions {
  auth: Auth;
  staysSignedIn: () => Promise<boolean>;
  devUrl: string | undefined;
}

export function registerIpc({ auth, staysSignedIn, devUrl }: IpcOptions): void {
  /** Answers only the app's own interface, and only with arguments that match the schema. */
  function handle<Name extends keyof EclipseBridge, Args extends z.ZodTuple>(
    name: Name,
    args: Args,
    handler: (...args: [...z.output<Args>, sender: WebContents]) => ReturnType<EclipseBridge[Name]>,
  ): void {
    ipcMain.handle(IpcChannel[name], (event, ...received: unknown[]) => {
      if (!isTrustedSender(event.senderFrame, devUrl)) throw new Error('Untrusted sender');
      const parsed = args.safeParse(received);
      // The details could repeat a password, so they stay out of the message.
      if (!parsed.success) throw new Error(`Invalid arguments for ${name}`);
      return handler(...parsed.data, event.sender);
    });
  }

  handle('getAppInfo', z.tuple([]), async () => ({
    version: app.getVersion(),
    platform: process.platform as 'win32' | 'darwin' | 'linux',
    apiUrl: API_URL,
    staysSignedIn: await staysSignedIn(),
  }));
  handle('signIn', z.tuple([credentialsSchema]), (credentials) => auth.signIn(credentials));
  handle('signOut', z.tuple([]), () => auth.signOut());
  handle('getAccessToken', z.tuple([z.strictObject({ renew: z.boolean() })]), ({ renew }) =>
    auth.getAccessToken(renew),
  );
  // Asks where to save, like every download.
  handle('saveFile', z.tuple([storageUrl]), (url, sender) => {
    sender.downloadURL(url);
    return Promise.resolve();
  });
}
