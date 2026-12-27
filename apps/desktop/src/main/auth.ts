import { readFile, writeFile } from 'node:fs/promises';
import {
  type Credentials,
  ErrorCode,
  loginResultSchema,
  type SelfUser,
  tokensSchema,
} from '@eclipse/shared';
import { z } from 'zod';
import { type ApiResult, callApi } from '../shared/call-api.js';
import { isMissing, type SessionStore } from './session-store.js';

/** Renew this long before the end, so a token cannot expire on its way to the server. */
const EXPIRY_MARGIN_MS = 60_000;

export interface AuthOptions {
  apiUrl: string;
  fetcher: typeof fetch;
  store: SessionStore;
  /** Holds the device's ID. Not a secret: it only keeps the device list tidy. */
  deviceFile: string;
  device: { name: string; platform: string; appVersion: string };
}

/** Owns the session. Everything that touches the refresh token happens here, one at a time. */
export class Auth {
  private access: { token: string; expiresAt: number } | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: AuthOptions) {}

  signIn(credentials: Credentials): Promise<ApiResult<SelfUser>> {
    return this.inOrder(async () => {
      const { apiUrl, fetcher, store, device } = this.options;
      const id = await this.readDeviceId();
      const result = await callApi(fetcher, apiUrl, {
        method: 'POST',
        path: '/auth/login',
        schema: loginResultSchema,
        body: { ...credentials, device: { ...device, ...(id && { id }) } },
      });
      if (!result.ok) return result;
      const { data } = result;
      await store.save(data.refreshToken);
      this.remember(data);
      if (data.deviceId !== id) await writeFile(this.options.deviceFile, data.deviceId);
      return { ok: true, data: data.user };
    });
  }

  /** Always signs out here. The server is told if it can be reached. */
  signOut(): Promise<void> {
    return this.inOrder(async () => {
      let token: ApiResult<string | null>;
      try {
        token = await this.currentToken(false);
      } finally {
        await this.forget();
      }
      if (!token.ok || !token.data) return;
      const { fetcher, apiUrl } = this.options;
      await callApi(fetcher, apiUrl, { method: 'POST', path: '/auth/logout', token: token.data });
    });
  }

  getAccessToken(renew = false): Promise<ApiResult<string | null>> {
    // What the caller saw, so that several callers with the same dead token renew it once.
    const seen = this.access?.token;
    return this.inOrder(() => this.currentToken(renew && this.access?.token === seen));
  }

  private async currentToken(renew: boolean): Promise<ApiResult<string | null>> {
    if (!renew && this.access && this.access.expiresAt - EXPIRY_MARGIN_MS > Date.now()) {
      return { ok: true, data: this.access.token };
    }
    const { apiUrl, fetcher, store } = this.options;
    const refreshToken = await store.load();
    if (!refreshToken) {
      this.access = null;
      return { ok: true, data: null };
    }
    const result = await callApi(fetcher, apiUrl, {
      method: 'POST',
      path: '/auth/refresh',
      schema: tokensSchema,
      body: { refreshToken },
    });
    if (result.ok) {
      await store.save(result.data.refreshToken);
      return { ok: true, data: this.remember(result.data) };
    }
    if (result.error.code === ErrorCode.INVALID_REFRESH_TOKEN) {
      await this.forget();
      return { ok: true, data: null };
    }
    // Offline is not signed out. The session is still there.
    return result;
  }

  private remember(tokens: z.output<typeof tokensSchema>): string {
    this.access = {
      token: tokens.accessToken,
      expiresAt: Date.parse(tokens.accessTokenExpiresAt),
    };
    return tokens.accessToken;
  }

  private async forget(): Promise<void> {
    this.access = null;
    await this.options.store.clear();
  }

  private async readDeviceId(): Promise<string | undefined> {
    try {
      return z.uuid().safeParse((await readFile(this.options.deviceFile, 'utf8')).trim()).data;
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
  }

  private inOrder<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task);
    // The caller handles the failure. The next task only needs to know that this one ended.
    this.queue = result.catch(() => undefined);
    return result;
  }
}
