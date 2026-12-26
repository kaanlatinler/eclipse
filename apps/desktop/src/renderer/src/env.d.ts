import type { EclipseBridge } from '../../shared/ipc.js';

declare global {
  interface Window {
    /** Provided by the preload script. */
    readonly eclipse: EclipseBridge;
  }
}
