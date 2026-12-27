import { useState } from 'react';
import type { Presence } from '@eclipse/shared';
import { cn } from '../lib/cn.js';
import { usePicture } from '../lib/pictures.js';

interface AvatarProps {
  name: string;
  color?: string | null | undefined;
  /** The ID of the picture. Without one, or until it is there, the letters are shown. */
  picture?: string | null | undefined;
  /** Shown as a small moon at the edge. */
  presence?: Presence;
  className?: string;
}

/** The picture, or the first letters of a name, on a disc of the person's color. */
export function Avatar({ name, color, picture, presence, className }: AvatarProps) {
  const url = usePicture(picture);
  const [broken, setBroken] = useState<string | null>(null);
  const letters = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
    .join('');
  return (
    <span
      aria-hidden
      className={cn(
        'bg-raised relative grid size-9 shrink-0 place-items-center rounded-full text-sm font-semibold uppercase',
        className,
      )}
      // The color is one of ours to paint with: the API only accepts #rrggbb.
      style={color ? { boxShadow: `inset 0 0 0 2px ${color}` } : undefined}
    >
      {letters}
      {url && url !== broken && (
        <img
          src={url}
          alt=""
          draggable={false}
          className={cn('absolute rounded-full object-cover', color ? 'inset-0.75' : 'inset-0')}
          onError={() => {
            setBroken(url);
          }}
        />
      )}
      {presence && (
        <PresenceMoon
          presence={presence}
          className="outline-penumbra absolute -right-0.5 -bottom-0.5 outline-3"
        />
      )}
    </span>
  );
}

export const PRESENCE_LABELS: Record<Presence, string> = {
  ONLINE: 'Online',
  IDLE: 'Away',
  DND: 'Do not disturb',
  OFFLINE: 'Offline',
};

/** Full when somebody is there, a crescent when they are away, and dark when they are gone. */
function PresenceMoon({ presence, className }: { presence: Presence; className: string }) {
  const phase = {
    ONLINE: 'bg-moonlight',
    IDLE: 'bg-penumbra shadow-[inset_4px_0_0_0_var(--color-moonlight)]',
    DND: 'bg-flare',
    OFFLINE: 'bg-penumbra shadow-[inset_0_0_0_2px_var(--color-muted)]',
  }[presence];
  return <span className={cn('size-3 rounded-full', phase, className)} />;
}
