import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';

export interface Cipher {
  /** False when nothing on this computer can protect the token. */
  isAvailable(): Promise<boolean>;
  encrypt(text: string): Promise<Buffer>;
  decrypt(data: Buffer): Promise<string>;
}

const storedSchema = z.object({ apiUrl: z.string(), refreshToken: z.string() });

/**
 * Keeps the refresh token, encrypted by the operating system. Without that protection it is
 * kept in memory only, never written in the clear.
 */
export class SessionStore {
  private memory: string | null = null;
  private readonly next: string;

  constructor(
    private readonly file: string,
    private readonly apiUrl: string,
    private readonly cipher: Cipher,
  ) {
    this.next = `${file}.new`;
  }

  persists(): Promise<boolean> {
    return this.cipher.isAvailable();
  }

  async load(): Promise<string | null> {
    // Newer than the file if the last write failed.
    if (this.memory !== null || !(await this.persists())) return this.memory;
    let encrypted: Buffer;
    try {
      encrypted = await readFile(this.file);
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
    try {
      const stored = storedSchema.parse(JSON.parse(await this.cipher.decrypt(encrypted)));
      // A token is only ever sent to the server that issued it.
      return stored.apiUrl === this.apiUrl ? stored.refreshToken : null;
    } catch (error) {
      // Copied from another computer, or the system key is gone. Signing in again replaces it.
      console.error(
        'The saved session cannot be read:',
        error instanceof Error ? error.name : 'unknown error',
      );
      return null;
    }
  }

  async save(refreshToken: string): Promise<void> {
    this.memory = refreshToken;
    if (!(await this.persists())) return;
    const data = await this.cipher.encrypt(JSON.stringify({ apiUrl: this.apiUrl, refreshToken }));
    // Written beside the old file and swapped in, so a crash leaves one complete version.
    await mkdir(dirname(this.file), { recursive: true });
    const handle = await open(this.next, 'w', 0o600);
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(this.next, this.file);
  }

  async clear(): Promise<void> {
    this.memory = null;
    await Promise.all([rm(this.file, { force: true }), rm(this.next, { force: true })]);
  }
}

export function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
