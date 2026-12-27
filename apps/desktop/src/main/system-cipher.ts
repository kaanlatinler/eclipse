import { safeStorage } from 'electron';
import type { Cipher } from './session-store.js';

/** Keychain on macOS, DPAPI on Windows, Secret Service or KWallet on Linux. */
export const systemCipher: Cipher = {
  async isAvailable() {
    // Electron's fallback on Linux is a fixed key, which protects nothing.
    if (process.platform === 'linux') {
      const backend = safeStorage.getSelectedStorageBackend();
      if (backend === 'basic_text' || backend === 'unknown') return false;
    }
    return safeStorage.isAsyncEncryptionAvailable();
  },
  encrypt: (text) => safeStorage.encryptStringAsync(text),
  decrypt: async (data) => (await safeStorage.decryptStringAsync(data)).result,
};
