import { type VoiceState, voiceTicketSchema } from '@eclipse/shared';
import type { Track } from 'livekit-client';
import { create } from 'zustand';
import { api, ApiError } from '../lib/api.js';
import { queryClient } from '../lib/query-client.js';
import { deviceProblem, useDevices } from './devices.js';
import { callsQuery } from './queries.js';
import type { Picture, SessionView, VoiceSession } from './session.js';

/** A voice channel, or the call of a conversation. */
export interface VoicePlace {
  id: string;
  /** Null for a conversation. */
  serverId: string | null;
  name: string;
}

interface Voice {
  /** Where the person is or is about to be. One place at a time. */
  place: VoicePlace | null;
  status: 'CONNECTING' | 'CONNECTED' | 'RECONNECTING';
  /** Kept when the person goes from one place to the next. */
  muted: boolean;
  deafened: boolean;
  view: SessionView;
  /** What went wrong last, or why it ended. */
  problem: string | null;
}

const NOTHING: SessionView = {
  reconnecting: false,
  quality: 'GOOD',
  rights: { microphone: false, camera: false, screen: false },
  camera: false,
  screen: false,
  speaking: new Set(),
};
/** Waiting times between attempts to come back. */
const RETRIES_MS = [1_000, 2_000, 4_000, 8_000, 15_000, 15_000];
const REPORT_MS = 150;

export const useVoice = create<Voice>(() => ({
  place: null,
  status: 'CONNECTING',
  muted: false,
  deafened: false,
  view: NOTHING,
  problem: null,
}));

let session: VoiceSession | null = null;
/** Counts places. Work that began for an earlier one stops. */
let turn = 0;
/** Whether the server has let the person in here already. */
let entered = false;
let retry: ReturnType<typeof setTimeout> | undefined;
let report: ReturnType<typeof setTimeout> | undefined;

const chosenState = (): VoiceState => {
  const { muted, deafened } = useVoice.getState();
  return { muted, deafened };
};

function drop(): void {
  turn++;
  entered = false;
  clearTimeout(retry);
  clearTimeout(report);
  session?.close();
  session = null;
}

function end(problem: string | null): void {
  drop();
  useVoice.setState({ place: null, view: NOTHING, problem });
}

/** Goes there, and leaves the place where the person was. */
export function join(place: VoicePlace, { camera = false } = {}): void {
  if (useVoice.getState().place?.id === place.id) return;
  drop();
  useVoice.setState({ place, status: 'CONNECTING', view: NOTHING, problem: null });
  void connect(turn, place, 0, camera);
}

export function leave(): void {
  if (!useVoice.getState().place) return;
  end(null);
  tellGone();
}

/** For signing out: the server ends it together with the session. */
export function forgetVoice(): void {
  end(null);
  useVoice.setState({ muted: false, deafened: false });
}

function tellGone(): void {
  api({ method: 'DELETE', path: '/voice' }).catch((error: unknown) => {
    // LiveKit tells the server as well, only later.
    console.warn('The server was not told about leaving:', error);
  });
}

async function connect(
  current: number,
  place: VoicePlace,
  attempt: number,
  camera: boolean,
): Promise<void> {
  const path = place.serverId ? `/channels/${place.id}/voice` : `/conversations/${place.id}/call`;
  let opened: VoiceSession | null = null;
  try {
    // Coming back to a call that ended meanwhile must not start a new one.
    if (entered && place.serverId === null && !(await callGoesOn(place.id))) {
      if (current === turn) end('The call has ended.');
      return;
    }
    const [{ VoiceSession }, ticket] = await Promise.all([
      import('./session.js'),
      api({ method: 'POST', path, body: chosenState(), schema: voiceTicketSchema }),
    ]);
    if (current !== turn) {
      // Left before the answer came, so the server still expects the person.
      if (!useVoice.getState().place) tellGone();
      return;
    }
    entered = true;
    opened = new VoiceSession(chosenState(), {
      onChange: (view) => {
        if (current !== turn) return;
        const { view: before } = useVoice.getState();
        useVoice.setState({ view, status: view.reconnecting ? 'RECONNECTING' : 'CONNECTED' });
        if (view.camera !== before.camera || view.screen !== before.screen) reportSoon();
      },
      onProblem: (problem) => {
        if (current === turn) useVoice.setState({ problem });
      },
      onMayTalk: () => {
        if (current !== turn || useVoice.getState().muted) return;
        choose({ muted: true });
        useVoice.setState({ problem: 'You can talk here now. Unmute when you’re ready.' });
      },
      onEnd: (reason) => {
        if (current !== turn) return;
        session = null;
        if (reason === 'LOST') again(current, place, 0, useVoice.getState().view.camera);
        else {
          const call = place.serverId === null && reason === 'CLOSED';
          end(call ? 'The call has ended.' : `You’re no longer in ${place.name}.`);
        }
      },
    });
    session = opened;
    await opened.connect(ticket);
  } catch (error) {
    opened?.close();
    if (current !== turn) return;
    session = null;
    if (error instanceof ApiError && error.code !== 'UNREACHABLE') {
      end(error.message);
      return;
    }
    console.warn('No voice connection:', error);
    again(current, place, attempt, camera);
    return;
  }
  // `turn` may have moved on while it connected.
  if (current !== turn) {
    opened.close();
    return;
  }
  reportSoon();
  if (camera) await setCamera(true);
}

async function callGoesOn(conversationId: string): Promise<boolean> {
  const calls = await queryClient.query({ ...callsQuery, staleTime: 0 });
  return calls.some((call) => call.conversationId === conversationId);
}

function again(current: number, place: VoicePlace, attempt: number, camera: boolean): void {
  const wait = RETRIES_MS[attempt];
  if (wait === undefined) {
    end(`Eclipse could not connect you to ${place.name}. Check your connection and try again.`);
    return;
  }
  useVoice.setState({ status: 'RECONNECTING', view: NOTHING });
  retry = setTimeout(() => void connect(current, place, attempt + 1, camera), wait);
}

/** Tells the others what changed. They see the camera and screen sooner that way, too. */
function reportSoon(): void {
  clearTimeout(report);
  const current = turn;
  report = setTimeout(() => {
    if (current !== turn || !useVoice.getState().place) return;
    api({ method: 'PUT', path: '/voice/state', body: chosenState() }).catch((error: unknown) => {
      console.warn('The others were not told about a change:', error);
    });
  }, REPORT_MS);
}

function choose(state: Partial<VoiceState>): void {
  useVoice.setState({ ...state, problem: null });
  session?.setState(chosenState());
  if (session) reportSoon();
}

/** Somebody who hears nobody is muted, too. Unmuting means they want to take part again. */
export function toggleMuted(): void {
  const { muted, deafened } = useVoice.getState();
  choose(muted || deafened ? { muted: false, deafened: false } : { muted: true });
}
export function toggleDeafened(): void {
  choose({ deafened: !useVoice.getState().deafened });
}

export async function setCamera(on: boolean): Promise<void> {
  useVoice.setState({ problem: null });
  try {
    await session?.setCamera(on);
  } catch (error) {
    useVoice.setState({ problem: deviceProblem(error, 'camera') });
  }
}

/** Shares the screen or window with this ID, from the list the main process just gave. */
export async function shareScreen(sourceId: string): Promise<void> {
  useVoice.setState({ problem: null });
  try {
    if (await window.eclipse.chooseScreen(sourceId)) await session?.setScreen(true);
    else useVoice.setState({ problem: 'That window is no longer there. Pick another one.' });
  } catch (error) {
    console.warn('The screen could not be shared:', error);
    useVoice.setState({
      problem:
        'Eclipse could not record that. Your computer may ask you to allow screen recording first.',
    });
  }
}
export async function stopScreen(): Promise<void> {
  await session?.setScreen(false);
}

export function dismissProblem(): void {
  useVoice.setState({ problem: null });
}

/** Changes with every new `view`. */
export const pictureOf = (userId: string, picture: Picture): Track | null =>
  session?.pictureOf(userId, picture) ?? null;

const isText = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.matches('input, textarea, select'));

/** The shortcut works while another program is in front. It does nothing outside of a call. */
window.eclipse.onMutePressed(() => {
  if (useVoice.getState().place) toggleMuted();
});

/** Push to talk. The app hears keys only while its window is in front. */
export function watchTalkKey(): () => void {
  let held: string | null = null;
  const release = () => {
    held = null;
    session?.talk(false);
  };
  const onDown = (event: KeyboardEvent) => {
    const { pushToTalk, talkKey } = useDevices.getState();
    if (!pushToTalk || !session || event.code !== talkKey.code) return;
    if (event.key.length === 1 && isText(event.target)) return;
    if (!isText(event.target)) event.preventDefault();
    held = event.code;
    session.talk(true);
  };
  const onUp = (event: KeyboardEvent) => {
    if (held === null) return;
    // macOS does not say when a key goes up while Command is down.
    if (event.code === held || event.key === 'Meta') release();
  };
  // Whenever the end of the key could be missed, it counts as up.
  const stopWatching = useDevices.subscribe((now, before) => {
    if (now.pushToTalk !== before.pushToTalk || now.talkKey !== before.talkKey) release();
  });
  window.addEventListener('keydown', onDown, true);
  window.addEventListener('keyup', onUp, true);
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', release);
  return () => {
    stopWatching();
    window.removeEventListener('keydown', onDown, true);
    window.removeEventListener('keyup', onUp, true);
    window.removeEventListener('blur', release);
    document.removeEventListener('visibilitychange', release);
  };
}
