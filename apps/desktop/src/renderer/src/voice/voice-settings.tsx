import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../components/button.js';
import { Section } from '../components/section.js';
import { Checkbox, Select } from '../components/select.js';
import { queryClient } from '../lib/query-client.js';
import {
  deviceProblem,
  type Devices,
  microphoneOptions,
  RESOLUTIONS,
  useDevices,
} from './devices.js';

const QUALITIES: Record<Devices['quality'], string> = {
  LOW: 'Low, for slow connections',
  STANDARD: 'Standard, 720p',
  HIGH: 'High, 1080p',
};
const KINDS = {
  microphone: { label: 'Microphone', kind: 'audioinput' },
  speaker: { label: 'Speaker', kind: 'audiooutput' },
  camera: { label: 'Camera', kind: 'videoinput' },
} as const;

const connectedQuery = {
  queryKey: ['devices'],
  queryFn: () => navigator.mediaDevices.enumerateDevices(),
  staleTime: 0,
};

/** Saved on this computer. A change applies to a running call at once. */
export function VoiceSettings() {
  const devices = useDevices();
  const { data: connected = [] } = useQuery(connectedQuery);
  useEffect(() => {
    const reread = () => void queryClient.invalidateQueries({ queryKey: connectedQuery.queryKey });
    navigator.mediaDevices.addEventListener('devicechange', reread);
    return () => {
      navigator.mediaDevices.removeEventListener('devicechange', reread);
    };
  }, []);
  return (
    <Section title="Voice and video">
      <div className="space-y-4">
        {(Object.keys(KINDS) as (keyof typeof KINDS)[]).map((name) => {
          const { label, kind } = KINDS[name];
          const options = connected.filter(
            (device) => device.kind === kind && !['', 'default'].includes(device.deviceId),
          );
          const chosen = devices[name];
          return (
            <Select
              key={name}
              label={label}
              value={chosen ?? ''}
              onChange={({ target }) => {
                useDevices.setState({ [name]: target.value || null });
              }}
            >
              <option value="">Chosen by the system</option>
              {chosen !== null && !options.some(({ deviceId }) => deviceId === chosen) && (
                <option value={chosen}>Not connected</option>
              )}
              {options.map((device, index) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {device.label || `${label} ${index + 1}`}
                </option>
              ))}
            </Select>
          );
        })}
        <Select
          label="Camera quality"
          value={devices.quality}
          onChange={({ target }) => {
            useDevices.setState({ quality: target.value as Devices['quality'] });
          }}
        >
          {Object.entries(QUALITIES).map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </Select>
        <div>
          <Checkbox
            label="Filter background noise"
            checked={devices.noiseSuppression}
            onChange={({ target }) => {
              useDevices.setState({ noiseSuppression: target.checked });
            }}
          />
          <Checkbox
            label="Push to talk"
            checked={devices.pushToTalk}
            onChange={({ target }) => {
              useDevices.setState({ pushToTalk: target.checked });
            }}
          />
          {devices.pushToTalk && <TalkKey name={devices.talkKey.name} />}
        </div>
        <Test key={`${devices.microphone} ${devices.camera} ${devices.quality}`} />
      </div>
    </Section>
  );
}

function TalkKey({ name }: { name: string }) {
  const [listening, setListening] = useState(false);
  return (
    <div className="mt-1 ml-6.5 space-y-1.5">
      <Button
        variant="quiet"
        aria-label={listening ? 'Press a key' : `Key to talk: ${name}`}
        onClick={() => {
          setListening(true);
        }}
        onBlur={() => {
          setListening(false);
        }}
        onKeyDown={(event) => {
          if (!listening) return;
          event.preventDefault();
          setListening(false);
          if (event.code === 'Escape' || event.code === '') return;
          useDevices.setState({
            talkKey: {
              code: event.code,
              name: event.key === ' ' ? 'Space' : event.key.slice(0, 20),
            },
          });
        }}
      >
        {listening ? 'Press a key' : name}
      </Button>
      <p className="text-muted text-xs">
        Works while the Eclipse window is in front. Letters don’t count while you’re writing.
      </p>
    </div>
  );
}

/** Opens the microphone and the camera only for the person themselves. */
function Test() {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  const hasCamera = (stream?.getVideoTracks().length ?? 0) > 0;
  useEffect(() => {
    if (video.current) video.current.srcObject = stream;
    return () => {
      for (const track of stream?.getTracks() ?? []) track.stop();
    };
  }, [stream]);
  const start = async (device: 'microphone' | 'camera') => {
    setProblem(null);
    const { camera, quality, ...others } = useDevices.getState();
    const { width, height } = RESOLUTIONS[quality];
    try {
      const opened = await navigator.mediaDevices.getUserMedia(
        device === 'microphone'
          ? { audio: microphoneOptions({ camera, quality, ...others }) }
          : {
              video: {
                width,
                height,
                ...(camera !== null && { deviceId: { ideal: camera } }),
              },
            },
      );
      // The settings may have been closed while the computer asked for permission.
      if (shown.current) setStream(opened);
      else for (const track of opened.getTracks()) track.stop();
    } catch (error) {
      setProblem(deviceProblem(error, device));
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex gap-3">
        {stream ? (
          <Button
            variant="quiet"
            onClick={() => {
              setStream(null);
            }}
          >
            Stop test
          </Button>
        ) : (
          <>
            <Button variant="quiet" onClick={() => void start('microphone')}>
              Test microphone
            </Button>
            <Button variant="quiet" onClick={() => void start('camera')}>
              Test camera
            </Button>
          </>
        )}
      </div>
      {problem && (
        <p role="alert" className="text-flare">
          {problem}
        </p>
      )}
      {stream && !hasCamera && <Level stream={stream} />}
      <video
        ref={video}
        autoPlay
        muted
        playsInline
        aria-label="Your camera"
        hidden={!hasCamera}
        className="aspect-video w-full -scale-x-100 rounded-lg object-cover"
      />
    </div>
  );
}

/** How loud the microphone is at the moment. */
function Level({ stream }: { stream: MediaStream }) {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    const audio = new AudioContext();
    const analyser = new AnalyserNode(audio, { fftSize: 1024 });
    audio.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const power = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length;
      // From -60 dB, about the noise of a quiet room, to 0.
      setLevel(Math.round(Math.min(100, Math.max(0, 100 + (10 * Math.log10(power)) / 0.6))));
    }, 80);
    return () => {
      clearInterval(timer);
      void audio.close();
    };
  }, [stream]);
  return (
    <div>
      <div
        role="meter"
        aria-label="Loudness of your microphone"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={level}
        className="bg-line h-2 overflow-hidden rounded-full"
      >
        <div className="bg-corona h-full" style={{ width: `${level}%` }} />
      </div>
      <p className="text-muted mt-1.5 text-xs">Say something. The bar moves when you’re heard.</p>
    </div>
  );
}
