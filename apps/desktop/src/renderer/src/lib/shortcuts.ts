import { useEffect, useLayoutEffect, useRef } from 'react';

const isMac = (await window.eclipse.getAppInfo()).platform === 'darwin';

/**
 * Keys that work anywhere in the window. The physical key counts where a letter could be
 * somewhere else, and Mod is Command on a Mac and Control everywhere else.
 */
export const SHORTCUTS = {
  switcher: { keys: 'Mod+K', does: 'Go to a server, channel or person' },
  search: { keys: 'Mod+F', does: 'Search the messages here' },
  previousPlace: { keys: 'Alt+ArrowUp', does: 'Previous channel or conversation' },
  nextPlace: { keys: 'Alt+ArrowDown', does: 'Next channel or conversation' },
  previousServer: { keys: 'Mod+Alt+ArrowUp', does: 'Previous server' },
  nextServer: { keys: 'Mod+Alt+ArrowDown', does: 'Next server' },
  mute: { keys: 'Mod+Shift+M', does: 'Mute or unmute yourself' },
  deafen: { keys: 'Mod+Shift+D', does: 'Stop or start hearing others' },
  settings: { keys: 'Mod+,', does: 'Your account and settings' },
  help: { keys: 'Mod+/', does: 'This list' },
} as const satisfies Record<string, { keys: string; does: string }>;
export type ShortcutId = keyof typeof SHORTCUTS;

/** These make sense while a dialog is open. The others would move something behind it. */
const ALWAYS: ReadonlySet<ShortcutId> = new Set(['mute', 'deafen']);

const handlers = new Map<ShortcutId, () => void>();

/** Handles a shortcut for as long as the component is there. Without one, nothing happens. */
export function useShortcut(id: ShortcutId, handle: () => void): void {
  const latest = useRef(handle);
  // With the drawing, not after it: the next key may come right away.
  useLayoutEffect(() => {
    latest.current = handle;
  });
  useEffect(() => {
    const run = () => {
      latest.current();
    };
    handlers.set(id, run);
    return () => {
      if (handlers.get(id) === run) handlers.delete(id);
    };
  }, [id]);
}

export function watchShortcuts(): () => void {
  const onDown = (event: KeyboardEvent) => {
    // Taken already, such as by the field where somebody chooses keys.
    if (event.isComposing || event.defaultPrevented) return;
    const id = (Object.keys(SHORTCUTS) as ShortcutId[]).find((name) =>
      matches(event, SHORTCUTS[name].keys),
    );
    if (!id) return;
    // Taken in any case, so that the same keys never do something else now and then.
    event.preventDefault();
    if (event.repeat && !id.endsWith('Place') && !id.endsWith('Server')) return;
    if (!ALWAYS.has(id) && document.querySelector('[role="dialog"]')) return;
    handlers.get(id)?.();
  };
  window.addEventListener('keydown', onDown);
  return () => {
    window.removeEventListener('keydown', onDown);
  };
}

function matches(event: KeyboardEvent, keys: string): boolean {
  const parts = keys.split('+');
  const key = parts.pop() ?? '';
  const wants = (name: string) => parts.includes(name);
  return (
    (/^[A-Z]$/.test(key) ? event.code === `Key${key}` : event.key === key) &&
    event.altKey === wants('Alt') &&
    // Signs need Shift on some keyboards and not on others.
    (event.shiftKey === wants('Shift') || /^[,/]$/.test(key)) &&
    (isMac ? event.metaKey : event.ctrlKey) === wants('Mod') &&
    !(isMac ? event.ctrlKey : event.metaKey)
  );
}

const NAMES: Record<string, string> = {
  Mod: isMac ? '⌘' : 'Ctrl',
  Alt: isMac ? '⌥' : 'Alt',
  Shift: isMac ? '⇧' : 'Shift',
  ArrowUp: '↑',
  ArrowDown: '↓',
};
/** As they are written on the keyboard. */
export const keysOf = (keys: string): string[] => keys.split('+').map((key) => NAMES[key] ?? key);

/** The entry before or after the current one, around the end. */
export function neighbour<Entry>(
  entries: readonly Entry[],
  isCurrent: (entry: Entry) => boolean,
  step: 1 | -1,
): Entry | undefined {
  const index = entries.findIndex(isCurrent);
  if (index < 0) return entries.at(step === 1 ? 0 : -1);
  return entries.at((index + step) % entries.length);
}
