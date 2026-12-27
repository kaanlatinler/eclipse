import {
  desktopCapturer,
  type MediaAccessPermissionRequest,
  type Session,
  systemPreferences,
  type WebContents,
} from 'electron';
import type { ScreenSource } from '../shared/ipc.js';
import { isTrustedSender } from './security.js';

/** How long a choice counts. The page asks for the picture right after it. */
const CHOICE_MS = 10_000;

/** What the person was last shown to choose from. Nothing else can be shared. */
let offered = new Map<string, Electron.DesktopCapturerSource>();
let chosen: { source: Electron.DesktopCapturerSource; until: number; granted: boolean } | null =
  null;

/** Screens and windows, with a small picture of each. */
export async function listScreens(): Promise<ScreenSource[]> {
  chosen = null;
  const sources = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 320, height: 200 },
  });
  offered = new Map(sources.map((source) => [source.id, source]));
  const list = sources.map(({ id, name, thumbnail }): ScreenSource => ({
    id,
    name: name.slice(0, 200),
    kind: id.startsWith('screen:') ? 'SCREEN' : 'WINDOW',
    thumbnail: thumbnail.isEmpty() ? null : thumbnail.toDataURL(),
  }));
  // macOS names the windows first, the other systems the screens.
  return [
    ...list.filter(({ kind }) => kind === 'SCREEN'),
    ...list.filter(({ kind }) => kind === 'WINDOW'),
  ];
}

/** False if it was not on offer. */
export function chooseScreen(id: string): boolean {
  const source = offered.get(id);
  offered = new Map();
  chosen = source ? { source, until: Date.now() + CHOICE_MS, granted: false } : null;
  return source !== undefined;
}

/**
 * Lets the app's own interface use the microphone, the camera and one screen or window that the
 * person has just picked. Everything else a page could ask for stays denied.
 */
export function allowMedia(session: Session, devUrl: string | undefined): void {
  const isOurs = (contents: WebContents | null) =>
    contents !== null && isTrustedSender(contents.mainFrame, devUrl);

  session.setPermissionRequestHandler((contents, permission, callback, details) => {
    if (!details.isMainFrame || !isOurs(contents)) {
      callback(false);
    } else if (permission === 'media') {
      askSystem((details as MediaAccessPermissionRequest).mediaTypes ?? []).then(
        callback,
        (error: unknown) => {
          console.error('Could not ask for the camera or microphone:', error);
          callback(false);
        },
      );
    } else {
      // Asked first, before the source is. Once for each choice.
      const granted =
        permission === 'display-capture' &&
        chosen !== null &&
        !chosen.granted &&
        chosen.until >= Date.now();
      if (granted && chosen) chosen.granted = true;
      callback(granted);
    }
  });
  // Needed to see the names of devices, and to play sound on a chosen one.
  session.setPermissionCheckHandler(
    (contents, permission, _origin, { isMainFrame }) =>
      isMainFrame &&
      isOurs(contents) &&
      (permission === 'media' || permission === 'speaker-selection'),
  );
  session.setDisplayMediaRequestHandler((request, callback) => {
    const choice = chosen;
    chosen = null;
    const inTime = choice?.granted === true && choice.until >= Date.now();
    if (!inTime || !request.userGesture || !isTrustedSender(request.frame, devUrl)) {
      callback(null);
      return;
    }
    callback({ video: choice.source });
  });
}

/** macOS asks the person itself, once for each kind. */
async function askSystem(types: readonly ('video' | 'audio')[]): Promise<boolean> {
  if (process.platform !== 'darwin') return true;
  for (const type of types) {
    const granted = await systemPreferences.askForMediaAccess(
      type === 'video' ? 'camera' : 'microphone',
    );
    if (!granted) return false;
  }
  return true;
}
