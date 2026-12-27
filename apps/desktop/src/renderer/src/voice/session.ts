import { parseVoiceIdentity, type VoiceState, type VoiceTicket } from '@eclipse/shared';
import {
  ConnectionQuality,
  DisconnectReason,
  type Participant,
  type RemoteTrack,
  Room,
  RoomEvent,
  Track,
} from 'livekit-client';
import {
  deviceProblem,
  type Devices,
  microphoneOptions,
  RESOLUTIONS,
  useDevices,
} from './devices.js';

export type Picture = 'camera' | 'screen';
const SOURCES = { camera: Track.Source.Camera, screen: Track.Source.ScreenShare };

export interface Rights {
  microphone: boolean;
  camera: boolean;
  screen: boolean;
}
/** What the interface shows about a connection. */
export interface SessionView {
  reconnecting: boolean;
  quality: 'GOOD' | 'WEAK' | 'LOST';
  rights: Rights;
  camera: boolean;
  screen: boolean;
  /** Everybody who can be heard right now. */
  speaking: ReadonlySet<string>;
}
export interface SessionEvents {
  onChange: (view: SessionView) => void;
  onProblem: (message: string) => void;
  /** Not after `close`. `REMOVED` is final, after `LOST` it is worth trying again. */
  onEnd: (reason: 'REMOVED' | 'CLOSED' | 'LOST') => void;
}

/** One connection to one room of LiveKit: what is sent, and what is heard and seen. */
export class VoiceSession {
  private readonly room: Room;
  private readonly ears = new Map<string, HTMLMediaElement>();
  private readonly stopWatching: () => void;
  private state: VoiceState;
  private talking = false;
  private reconnecting = false;
  private closed = false;
  /** Changes of the microphone happen one after another. */
  private microphoneWork: Promise<void> = Promise.resolve();

  constructor(
    state: VoiceState,
    private readonly events: SessionEvents,
  ) {
    const devices = useDevices.getState();
    this.state = state;
    this.room = new Room({
      // Sends and receives only as much video as somebody is looking at.
      adaptiveStream: true,
      dynacast: true,
      audioCaptureDefaults: microphoneOptions(devices),
      ...(devices.speaker !== null && { audioOutput: { deviceId: devices.speaker } }),
    });
    const changed = () => {
      this.changed();
    };
    for (const event of [
      RoomEvent.ParticipantConnected,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
      RoomEvent.ActiveSpeakersChanged,
      RoomEvent.ConnectionQualityChanged,
    ] as const) {
      this.room.on(event, changed);
    }
    this.room
      .on(RoomEvent.TrackSubscribed, (track) => {
        if (track.kind === Track.Kind.Audio) this.hear(track);
        changed();
      })
      .on(RoomEvent.TrackUnsubscribed, (track) => {
        if (track.kind === Track.Kind.Audio) this.unhear(track);
        changed();
      })
      .on(RoomEvent.ParticipantPermissionsChanged, () => {
        this.updateMicrophone();
        changed();
      })
      .on(RoomEvent.Reconnecting, () => {
        this.reconnecting = true;
        changed();
      })
      .on(RoomEvent.Reconnected, () => {
        this.reconnecting = false;
        changed();
      })
      .on(RoomEvent.Disconnected, (reason) => {
        if (this.closed) return;
        this.release();
        if (reason === DisconnectReason.ROOM_DELETED) this.events.onEnd('CLOSED');
        else if (
          reason === DisconnectReason.PARTICIPANT_REMOVED ||
          reason === DisconnectReason.DUPLICATE_IDENTITY
        ) {
          this.events.onEnd('REMOVED');
        } else this.events.onEnd('LOST');
      });
    this.stopWatching = useDevices.subscribe((now, before) => {
      this.useNewDevices(now, before).catch((error: unknown) => {
        this.events.onProblem('The device you chose could not be used.');
        console.warn('A device could not be changed:', error);
      });
    });
  }

  async connect({ url, token }: VoiceTicket): Promise<void> {
    await this.room.connect(url, token);
    this.updateMicrophone();
    this.changed();
  }

  close(): void {
    if (this.closed) return;
    this.release();
    this.room.disconnect().catch((error: unknown) => {
      console.warn('The voice connection did not close cleanly:', error);
    });
  }

  private release(): void {
    this.closed = true;
    this.stopWatching();
    for (const element of this.ears.values()) element.remove();
    this.ears.clear();
  }

  setState(state: VoiceState): void {
    this.state = state;
    for (const element of this.ears.values()) element.muted = state.deafened;
    this.updateMicrophone();
  }

  /** Whether the key for push to talk is down. */
  talk(talking: boolean): void {
    if (this.talking === talking) return;
    this.talking = talking;
    this.updateMicrophone();
  }

  async setCamera(on: boolean): Promise<void> {
    const { camera, quality } = useDevices.getState();
    await this.room.localParticipant.setCameraEnabled(on, {
      ...(camera !== null && { deviceId: { ideal: camera } }),
      resolution: RESOLUTIONS[quality],
    });
    this.changed();
  }

  /** Shares what was chosen in the main process, and nothing without a choice. */
  async setScreen(on: boolean): Promise<void> {
    await this.room.localParticipant.setScreenShareEnabled(on, {
      audio: false,
      contentHint: 'detail',
      resolution: { width: 1920, height: 1080, frameRate: 15 },
    });
    this.changed();
  }

  /** What somebody shows, or null. */
  pictureOf(userId: string, picture: Picture): Track | null {
    const { localParticipant, remoteParticipants } = this.room;
    const person = [localParticipant, ...remoteParticipants.values()].find(
      (participant) => idOf(participant) === userId,
    );
    const publication = person?.getTrackPublication(SOURCES[picture]);
    return publication && !publication.isMuted ? (publication.track ?? null) : null;
  }

  private hear(track: RemoteTrack): void {
    const element = track.attach();
    element.muted = this.state.deafened;
    if (track.sid) this.ears.set(track.sid, element);
  }

  private unhear(track: RemoteTrack): void {
    for (const element of track.detach()) element.remove();
    if (track.sid) this.ears.delete(track.sid);
  }

  private get rights(): Rights {
    const { permissions } = this.room.localParticipant;
    const may = (source: Track.Source) =>
      permissions?.canPublish === true &&
      permissions.canPublishSources.includes(Track.sourceToProto(source));
    return {
      microphone: may(Track.Source.Microphone),
      camera: may(Track.Source.Camera),
      screen: may(Track.Source.ScreenShare),
    };
  }

  private updateMicrophone(): void {
    this.microphoneWork = this.microphoneWork
      .then(() => this.setMicrophone())
      .catch((error: unknown) => {
        if (!this.closed) this.events.onProblem(deviceProblem(error, 'microphone'));
      });
  }

  private async setMicrophone(): Promise<void> {
    if (this.closed || !this.rights.microphone) return;
    const { localParticipant } = this.room;
    const { pushToTalk } = useDevices.getState();
    const silent = this.state.muted || this.state.deafened;
    const on = !silent && (!pushToTalk || this.talking);
    if (!on && !silent && !localParticipant.getTrackPublication(Track.Source.Microphone)) {
      // Opened in advance, but silent. Otherwise the first word would get lost.
      const [track] = await localParticipant.createTracks({ audio: true });
      if (!track) return;
      await track.mute();
      await localParticipant.publishTrack(track, { source: Track.Source.Microphone });
    } else if (localParticipant.isMicrophoneEnabled !== on) {
      await localParticipant.setMicrophoneEnabled(on);
    }
  }

  private async useNewDevices(now: Devices, before: Devices): Promise<void> {
    const { localParticipant } = this.room;
    if (now.speaker !== before.speaker) {
      await this.room.switchActiveDevice('audiooutput', now.speaker ?? 'default');
    }
    if (now.microphone !== before.microphone || now.noiseSuppression !== before.noiseSuppression) {
      this.room.options.audioCaptureDefaults = microphoneOptions(now);
      const track = localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
      await track?.restartTrack(microphoneOptions(now));
    }
    if (now.camera !== before.camera || now.quality !== before.quality) {
      const publication = localParticipant.getTrackPublication(Track.Source.Camera);
      if (publication && !publication.isMuted) {
        await publication.videoTrack?.restartTrack({
          ...(now.camera !== null && { deviceId: { ideal: now.camera } }),
          resolution: RESOLUTIONS[now.quality],
        });
      }
    }
    if (now.pushToTalk !== before.pushToTalk) this.updateMicrophone();
  }

  private changed(): void {
    if (this.closed) return;
    const { localParticipant, activeSpeakers } = this.room;
    const quality = localParticipant.connectionQuality;
    this.events.onChange({
      reconnecting: this.reconnecting,
      quality:
        quality === ConnectionQuality.Lost
          ? 'LOST'
          : quality === ConnectionQuality.Poor
            ? 'WEAK'
            : 'GOOD',
      rights: this.rights,
      camera: localParticipant.isCameraEnabled,
      screen: localParticipant.isScreenShareEnabled,
      speaking: new Set(activeSpeakers.flatMap((participant) => idOf(participant) ?? [])),
    });
  }
}

const idOf = ({ identity }: Participant): string | undefined =>
  parseVoiceIdentity(identity)?.userId;
