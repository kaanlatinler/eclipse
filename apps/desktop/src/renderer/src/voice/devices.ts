import { z } from 'zod';
import { create } from 'zustand';

const devicesSchema = z.object({
  /** IDs of devices on this computer. Null is whatever the system prefers. */
  microphone: z.string().nullable(),
  speaker: z.string().nullable(),
  camera: z.string().nullable(),
  noiseSuppression: z.boolean(),
  /** Of the camera. */
  quality: z.enum(['LOW', 'STANDARD', 'HIGH']),
  /** With push to talk, others hear the person only while the key is down. */
  pushToTalk: z.boolean(),
  talkKey: z.object({ code: z.string(), name: z.string() }),
});
export type Devices = z.infer<typeof devicesSchema>;

const DEFAULTS: Devices = {
  microphone: null,
  speaker: null,
  camera: null,
  noiseSuppression: true,
  quality: 'STANDARD',
  pushToTalk: false,
  talkKey: { code: 'F8', name: 'F8' },
};
const KEY = 'eclipse.devices';

function stored(): Devices {
  try {
    // eslint-disable-next-line no-restricted-globals -- IDs of devices are not secret
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (saved === null) return DEFAULTS;
    return devicesSchema.parse({ ...DEFAULTS, ...(saved as object) });
  } catch (error) {
    console.warn('The saved device settings are not usable:', error);
    return DEFAULTS;
  }
}

/** Belongs to this computer, not to the account: another one has other devices. */
export const useDevices = create<Devices>(stored);
useDevices.subscribe((devices) => {
  // eslint-disable-next-line no-restricted-globals -- IDs of devices are not secret
  localStorage.setItem(KEY, JSON.stringify(devices));
});

/** Constraints for the microphone that the person chose. If it is gone, the system picks one. */
export const microphoneOptions = ({ microphone, noiseSuppression }: Devices) => ({
  ...(microphone !== null && { deviceId: { ideal: microphone } }),
  noiseSuppression,
  echoCancellation: true,
  autoGainControl: true,
});

export const RESOLUTIONS = {
  LOW: { width: 640, height: 360, frameRate: 24 },
  STANDARD: { width: 1280, height: 720, frameRate: 30 },
  HIGH: { width: 1920, height: 1080, frameRate: 30 },
} as const;

/** Why a camera or microphone could not be used, in words for the person. */
export function deviceProblem(error: unknown, device: 'camera' | 'microphone'): string {
  const name = error instanceof Error ? error.name : '';
  console.warn(`The ${device} could not be used:`, error);
  if (name === 'NotAllowedError') {
    return `Eclipse may not use your ${device}. Allow it in the privacy settings of your computer.`;
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return `No ${device} was found. Connect one and try again.`;
  }
  if (name === 'NotReadableError') {
    return `Your ${device} doesn’t answer. Another program may be using it.`;
  }
  return `Your ${device} could not be started.`;
}
