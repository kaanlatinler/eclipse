import { OpenDialog } from '../components/dialog.js';
import { keysOf, SHORTCUTS } from '../lib/shortcuts.js';

/** Those of the text field, which handles them itself. */
const WRITING = [
  { keys: 'Enter', does: 'Send' },
  { keys: 'Shift+Enter', does: 'New line' },
  { keys: 'ArrowUp', does: 'Change your last message, while the field is empty' },
  { keys: 'Esc', does: 'Don’t answer, or stop changing' },
];

export function ShortcutList({ onClose }: { onClose: () => void }) {
  return (
    <OpenDialog title="Keyboard shortcuts" onClose={onClose}>
      <Keys label="Everywhere" entries={Object.values(SHORTCUTS)} />
      <Keys label="While writing" entries={WRITING} />
      <p className="text-muted mt-5">
        You can also choose keys that mute you from any program, under Your account.
      </p>
    </OpenDialog>
  );
}

function Keys({
  label,
  entries,
}: {
  label: string;
  entries: readonly { keys: string; does: string }[];
}) {
  return (
    <section aria-label={label} className="mt-5 first-of-type:mt-0">
      <h3 className="mb-1 font-semibold">{label}</h3>
      <dl>
        {entries.map(({ keys, does }) => (
          <div key={keys} className="flex min-h-9 items-center justify-between gap-4">
            <dt>{does}</dt>
            <dd className="flex shrink-0 gap-1">
              {keysOf(keys).map((key) => (
                <kbd
                  key={key}
                  className="bg-raised border-line min-w-6 rounded border px-1.5 text-center font-sans text-xs leading-5 font-semibold"
                >
                  {key}
                </kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
