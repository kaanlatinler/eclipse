import type { ReactNode } from 'react';
import { Popover } from 'radix-ui';

/** A small set that covers most answers. The composer takes every emoji the system can type. */
const EMOJI: [string, string][] = [
  ['👍', 'Thumbs up'],
  ['👎', 'Thumbs down'],
  ['❤️', 'Heart'],
  ['😂', 'Tears of joy'],
  ['😮', 'Surprised'],
  ['😢', 'Crying'],
  ['😡', 'Angry'],
  ['🎉', 'Celebration'],
  ['🙏', 'Thank you'],
  ['👏', 'Applause'],
  ['🔥', 'Fire'],
  ['💯', 'One hundred'],
  ['👀', 'Eyes'],
  ['✅', 'Done'],
  ['❌', 'No'],
  ['❓', 'Question'],
  ['😀', 'Grinning'],
  ['😊', 'Smiling'],
  ['😉', 'Winking'],
  ['😍', 'In love'],
  ['🤔', 'Thinking'],
  ['😅', 'Relieved'],
  ['😎', 'Cool'],
  ['🥳', 'Partying'],
  ['😴', 'Asleep'],
  ['🤯', 'Mind blown'],
  ['🫡', 'Saluting'],
  ['🤝', 'Handshake'],
  ['💪', 'Strong'],
  ['🚀', 'Rocket'],
  ['☕', 'Coffee'],
  ['🌙', 'Moon'],
];

interface EmojiPickerProps {
  /** The button that opens it. */
  children: ReactNode;
  onPick: (emoji: string) => void;
}

export function EmojiPicker({ children, onPick }: EmojiPickerProps) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          aria-label="Emoji"
          className="bg-raised border-line z-30 grid grid-cols-8 gap-0.5 rounded-xl border p-2 shadow-2xl"
        >
          {EMOJI.map(([emoji, name]) => (
            <Popover.Close asChild key={emoji}>
              <button
                type="button"
                aria-label={name}
                title={name}
                className="hover:bg-line grid size-9 place-items-center rounded-lg text-xl"
                onClick={() => {
                  onPick(emoji);
                }}
              >
                {emoji}
              </button>
            </Popover.Close>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
