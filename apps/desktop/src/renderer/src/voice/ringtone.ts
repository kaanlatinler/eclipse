import { queryClient } from '../lib/query-client.js';
import { settingsQuery } from '../social/queries.js';
import { useDevices } from './devices.js';

const EVERY_MS = 3_000;
const NOTES = [523.25, 659.25, 783.99];

/** Three soft tones, again and again. Returns how to stop. Silent if sounds are off. */
export function startRinging(): () => void {
  if (!queryClient.getQueryData(settingsQuery.queryKey)?.notificationSounds) return () => undefined;
  const audio = new AudioContext();
  const { speaker } = useDevices.getState();
  if (speaker !== null) {
    // Newer than the types of TypeScript.
    (audio as AudioContext & { setSinkId: (id: string) => Promise<void> })
      .setSinkId(speaker)
      .catch((error: unknown) => {
        console.warn('Ringing on the default speaker instead:', error);
      });
  }
  const ring = () => {
    NOTES.forEach((frequency, index) => {
      const start = audio.currentTime + index * 0.18;
      const tone = new OscillatorNode(audio, { frequency });
      const volume = new GainNode(audio, { gain: 0 });
      volume.gain.linearRampToValueAtTime(0.12, start + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.001, start + 0.7);
      tone.connect(volume).connect(audio.destination);
      tone.start(start);
      tone.stop(start + 0.75);
    });
  };
  ring();
  const timer = setInterval(ring, EVERY_MS);
  return () => {
    clearInterval(timer);
    void audio.close();
  };
}
