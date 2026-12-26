import { hkdfSync } from 'node:crypto';

/** A separate key per purpose, so one cannot stand in for the other. */
export function deriveKey(secret: string, purpose: 'access-token' | 'email-code'): Buffer {
  return Buffer.from(hkdfSync('sha256', secret, '', `eclipse/${purpose}/v1`, 32));
}
