import { parseVoiceIdentity, type VoiceState, type VoiceTicket } from '@eclipse/shared';
import {
  ConnectionQuality,
  DisconnectReason,
  LocalAudioTrack,
  LocalVideoTrack,
  type CreateLocalTracksOptions,
  type LocalTrack,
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
  /** The right to talk came while the person was already there. */
  onMayTalk: () => void;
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
  private mayTalk = false;
  /** Devices that are open but not sent yet. */
  private readonly opening = new Map<Track.Source, LocalTrack | null>();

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
      RoomEvent.LocalTrackUnpublished,
      RoomEvent.ActiveSpeakersChanged,
      RoomEvent.ConnectionQualityChanged,
    ] as const) {
      this.room.on(event, changed);
    }
    this.room
      .on(RoomEvent.TrackSubscribed, (track) => {
        if (track.source === Track.Source.Microphone) this.hear(track);
        changed();
      })
      .on(RoomEvent.TrackUnsubscribed, (track) => {
        if (track.kind === Track.Kind.Audio) this.unhear(track);
        changed();
      })
      .on(RoomEvent.LocalTrackPublished, ({ source }) => {
        // After a lost connection LiveKit sends everything again, maybe not in the state of now.
        if (source === Track.Source.Microphone) this.updateMicrophone();
        changed();
      })
      .on(RoomEvent.ParticipantPermissionsChanged, () => {
        const before = this.mayTalk;
        this.mayTalk = this.rights.microphone;
        if (this.mayTalk && !before) this.events.onMayTalk();
        this.updateMicrophone();
        changed();
      })
      .on(RoomEvent.Reconnecting, () => {
        this.reconnecting = true;
        changed();
      })
      .on(RoomEvent.Reconnected, () => {
        this.reconnecting = false;
        this.updateMicrophone();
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
    this.mayTalk = this.rights.microphone;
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
    for (const track of this.opening.values()) track?.stop();
    this.opening.clear();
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
    const { localParticipant } = this.room;
    if (on && !localParticipant.getTrackPublication(Track.Source.Camera)) {
      await this.open(Track.Source.Camera, {
        video: {
          ...(camera !== null && { deviceId: { ideal: camera } }),
          resolution: RESOLUTIONS[quality],
        },
      });
    } else await localParticipant.setCameraEnabled(on);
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

  /** Opens a device and sends it. If the person leaves meanwhile, the device is closed again. */
  private async open(
    source: Track.Source,
    options: CreateLocalTracksOptions,
    { muted = false } = {},
  ): Promise<void> {
    // The person can leave at any moment.
    const left = () => this.closed;
    if (left() || this.opening.has(source)) return;
    const { localParticipant } = this.room;
    let track: LocalTrack | undefined;
    this.opening.set(source, null);
    try {
      [track] = await localParticipant.createTracks(options);
      if (!track) return;
      if (left()) {
        track.stop();
        return;
      }
      this.opening.set(source, track);
      if (muted) await track.mute();
      await localParticipant.publishTrack(track, { source });
    } catch (error) {
      track?.stop();
      if (!left()) throw error;
    } finally {
      this.opening.delete(source);
    }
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

  private get silent(): boolean {
    return this.state.muted || this.state.deafened;
  }
  private get sends(): boolean {
    return !this.silent && (!useDevices.getState().pushToTalk || this.talking);
  }

  private updateMicrophone(): void {
    // At once. The rest may have to wait for the connection.
    if (!this.sends) this.gate();
    this.microphoneWork = this.microphoneWork
      .then(() => this.setMicrophone())
      .catch((error: unknown) => {
        if (!this.closed) this.events.onProblem(deviceProblem(error, 'microphone'));
      });
  }

  private async setMicrophone(): Promise<void> {
    if (this.closed || !this.rights.microphone) return;
    const { localParticipant } = this.room;
    const isSent = () =>
      localParticipant.getTrackPublication(Track.Source.Microphone) !== undefined;
    // Also if it seems to be off: this waits until LiveKit has sent everything again after a lost
    // connection, and what it sends then may be on.
    if (!this.sends || !isSent()) await localParticipant.setMicrophoneEnabled(false);
    if (!isSent()) {
      // With push to talk it is opened in advance, but silent. Otherwise the first word gets lost.
      if (!this.silent) {
        await this.open(Track.Source.Microphone, { audio: true }, { muted: !this.sends });
      }
    } else if (this.sends && !localParticipant.isMicrophoneEnabled) {
      await localParticipant.setMicrophoneEnabled(true);
    }
    this.gate();
  }

  /** Lets sound through or not, right at the device. */
  private gate(): void {
    const { localParticipant } = this.room;
    const track = localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
    if (track) track.mediaStreamTrack.enabled = this.sends;
  }

  /** Changes the device of something that is being sent. */
  private async restart(source: Track.Source, change: (track: LocalTrack) => Promise<unknown>) {
    const track = this.room.localParticipant.getTrackPublication(source)?.track;
    if (!track) return;
    await change(track);
    if (this.closed) track.stop();
  }

  private async useNewDevices(now: Devices, before: Devices): Promise<void> {
    if (now.speaker !== before.speaker) {
      await this.room.switchActiveDevice('audiooutput', now.speaker ?? 'default');
    }
    if (now.microphone !== before.microphone || now.noiseSuppression !== before.noiseSuppression) {
      this.room.options.audioCaptureDefaults = microphoneOptions(now);
      await this.restart(Track.Source.Microphone, async (track) => {
        if (track instanceof LocalAudioTrack) await track.restartTrack(microphoneOptions(now));
      });
      this.updateMicrophone();
    }
    if (now.camera !== before.camera || now.quality !== before.quality) {
      await this.restart(Track.Source.Camera, async (track) => {
        if (!(track instanceof LocalVideoTrack) || track.isMuted) return;
        await track.restartTrack({
          ...(now.camera !== null && { deviceId: { ideal: now.camera } }),
          resolution: RESOLUTIONS[now.quality],
        });
      });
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
