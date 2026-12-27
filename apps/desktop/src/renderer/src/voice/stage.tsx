import { useEffect, useRef, useState } from 'react';
import type { SelfUser, VoiceMember } from '@eclipse/shared';
import type { Track } from 'livekit-client';
import { Grid2x2, HeadphoneOff, MicOff, RectangleHorizontal } from 'lucide-react';
import { Avatar } from '../components/avatar.js';
import { Button } from '../components/button.js';
import { IconButton } from '../components/icon-button.js';
import { cn } from '../lib/cn.js';
import { join, pictureOf, useVoice, type VoicePlace } from './voice.js';

interface StageProps {
  place: VoicePlace;
  members: VoiceMember[];
  self: SelfUser;
  /** Why the person cannot go in, or null. */
  closedBecause?: string | null;
}

interface Tile {
  key: string;
  member: VoiceMember;
  isScreen: boolean;
}

/** Everybody in a voice channel or call, with their cameras and screens. */
export function Stage({ place, members, self, closedBecause = null }: StageProps) {
  const voice = useVoice();
  const inside = voice.place?.id === place.id;
  const [layout, setLayout] = useState<'GRID' | 'SPEAKER'>('GRID');
  const [pinned, setPinned] = useState<string | null>(null);
  const lastSpeaker = useLastSpeaker(voice.view.speaking, self.id);

  if (!inside) return <Outside {...{ place, members, closedBecause }} />;

  const people = withSelf(members, self, voice);
  const tiles: Tile[] = people.flatMap((member) => [
    ...(pictureOf(member.id, 'screen')
      ? [{ key: `${member.id} screen`, member, isScreen: true }]
      : []),
    { key: member.id, member, isScreen: false },
  ]);
  const found = (key: string | null) => tiles.find((tile) => tile.key === key);
  // What somebody picked comes first, then a shared screen, then whoever speaks.
  const large =
    found(pinned) ??
    tiles.find(({ isScreen, member }) => isScreen && member.id !== self.id) ??
    (layout === 'SPEAKER' ? (found(lastSpeaker) ?? tiles[0]) : undefined);
  const rest = tiles.filter((tile) => tile !== large);
  const show = (tile: Tile, isLarge = false) => (
    <TileView
      key={tile.key}
      tile={tile}
      isSelf={tile.member.id === self.id}
      speaking={voice.view.speaking.has(tile.member.id)}
      pinned={tile.key === pinned}
      large={isLarge}
      onPin={() => {
        setPinned(tile.key === pinned ? null : tile.key);
      }}
    />
  );
  return (
    <div className="relative flex min-h-0 grow flex-col gap-3 p-4">
      {large ? (
        <>
          <ul aria-label="Main picture" className="grid min-h-0 grow">
            {show(large, true)}
          </ul>
          {rest.length > 0 && (
            <ul aria-label="People here" className="flex h-28 shrink-0 gap-3 overflow-x-auto">
              {rest.map((tile) => show(tile))}
            </ul>
          )}
        </>
      ) : (
        <ul
          aria-label="People here"
          className="grid min-h-0 grow auto-rows-fr gap-3 overflow-y-auto"
          style={{
            gridTemplateColumns: `repeat(${Math.ceil(Math.sqrt(tiles.length))}, minmax(0, 1fr))`,
          }}
        >
          {tiles.map((tile) => show(tile))}
        </ul>
      )}
      {people.length === 1 && voice.status === 'CONNECTED' && (
        <p role="status" className="text-muted text-center">
          Nobody else is here yet.
        </p>
      )}
      {people.length > 1 && (
        <IconButton
          label={layout === 'GRID' ? 'Show the speaker large' : 'Show everybody in a grid'}
          Icon={layout === 'GRID' ? RectangleHorizontal : Grid2x2}
          className="bg-umbra/80 absolute top-6 right-6"
          onClick={() => {
            setPinned(null);
            setLayout(layout === 'GRID' ? 'SPEAKER' : 'GRID');
          }}
        />
      )}
    </div>
  );
}

function Outside({
  place,
  members,
  closedBecause,
}: Pick<StageProps, 'place' | 'members'> & { closedBecause: string | null }) {
  return (
    <div className="grid min-h-0 grow place-content-center justify-items-center gap-4 p-6 text-center">
      {members.length > 0 ? (
        <>
          <ul aria-label="People here" className="flex max-w-120 flex-wrap justify-center gap-3">
            {members.map(({ id, name, accentColor, avatar }) => (
              <li key={id} title={name}>
                <Avatar name={name} color={accentColor} picture={avatar} className="size-12" />
                <span className="sr-only">{name}</span>
              </li>
            ))}
          </ul>
          <p>{sentence(members)}</p>
        </>
      ) : (
        <p className="text-muted">Nobody is in {place.name} right now.</p>
      )}
      {closedBecause ? (
        <p className="text-muted">{closedBecause}</p>
      ) : (
        <Button
          onClick={() => {
            join(place);
          }}
        >
          Join
        </Button>
      )}
    </div>
  );
}

function sentence(members: VoiceMember[]): string {
  const [first, second, ...others] = members;
  if (!first) return '';
  if (!second) return `${first.name} is here.`;
  if (others.length === 0) return `${first.name} and ${second.name} are here.`;
  return `${first.name}, ${second.name} and ${others.length} more are here.`;
}

/** The server needs a moment to list the person. Their own state is known here at once. */
function withSelf(
  members: VoiceMember[],
  { id, username, displayName, accentColor, avatar }: SelfUser,
  { muted, deafened, view }: ReturnType<typeof useVoice.getState>,
): VoiceMember[] {
  const { camera, screen } = view;
  const known = members.find((member) => member.id === id);
  const self = {
    ...(known ?? { id, username, name: displayName, accentColor, avatar }),
    muted,
    deafened,
    camera,
    screen,
  };
  return [self, ...members.filter((member) => member.id !== id)];
}

/** Whoever spoke last, so that the large picture stays when everybody is silent. */
function useLastSpeaker(speaking: ReadonlySet<string>, selfId: string): string | null {
  const [last, setLast] = useState<string | null>(null);
  if (last === null || !speaking.has(last)) {
    const next = [...speaking].find((id) => id !== selfId);
    if (next !== undefined && next !== last) setLast(next);
  }
  return last;
}

function TileView({
  tile: { member, isScreen },
  isSelf,
  speaking,
  pinned,
  large,
  onPin,
}: {
  tile: Tile;
  isSelf: boolean;
  speaking: boolean;
  pinned: boolean;
  large: boolean;
  onPin: () => void;
}) {
  const { id, name, accentColor, avatar, muted, deafened } = member;
  const track = pictureOf(id, isScreen ? 'screen' : 'camera');
  const label = isScreen ? `${name}’s screen` : name;
  const states = [
    speaking && !isScreen && 'speaking',
    !isScreen && (deafened ? 'not listening' : muted && 'muted'),
  ].filter(Boolean);
  return (
    <li className={cn('relative min-h-0 min-w-0', large ? 'h-full' : 'size-full min-w-40')}>
      <button
        type="button"
        aria-label={[label, ...states].join(', ')}
        aria-pressed={pinned}
        title={pinned ? 'Back to the overview' : 'Show large'}
        onClick={onPin}
        className={cn(
          'bg-penumbra grid size-full place-items-center overflow-hidden rounded-2xl border-2 border-transparent transition-colors',
          speaking && !isScreen && track && 'border-corona',
        )}
      >
        {track ? (
          <Picture track={track} contain={isScreen || large} mirrored={isSelf && !isScreen} />
        ) : (
          <span
            className={cn(
              'rounded-full transition-shadow duration-150',
              // The corona: light around a dark disc.
              speaking &&
                'shadow-[0_0_0_3px_var(--color-corona),0_0_36px_4px_color-mix(in_oklab,var(--color-corona)_45%,transparent)]',
            )}
          >
            <Avatar
              name={name}
              color={accentColor}
              picture={avatar}
              className={large ? 'size-28 text-4xl' : 'size-14 text-lg'}
            />
          </span>
        )}
      </button>
      <span className="bg-umbra/80 pointer-events-none absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-md px-2 py-0.5 text-xs">
        <span className="truncate">{isSelf && !isScreen ? 'You' : label}</span>
        {!isScreen && deafened && (
          <HeadphoneOff size={12} className="text-flare shrink-0" aria-hidden />
        )}
        {!isScreen && muted && !deafened && (
          <MicOff size={12} className="text-flare shrink-0" aria-hidden />
        )}
      </span>
    </li>
  );
}

function Picture({
  track,
  contain,
  mirrored,
}: {
  track: Track;
  contain: boolean;
  mirrored: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className={cn(
        'size-full min-h-0',
        contain ? 'object-contain' : 'object-cover',
        mirrored && '-scale-x-100',
      )}
    />
  );
}
