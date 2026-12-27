import { useEffect, useState } from 'react';
import { type Call, levelFor } from '@eclipse/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Phone, PhoneOff } from 'lucide-react';
import { Avatar } from '../components/avatar.js';
import { Button } from '../components/button.js';
import { api } from '../lib/api.js';
import { go } from '../lib/navigation.js';
import { show } from '../social/desktop-notifications.js';
import {
  conversationsQuery,
  friendsQuery,
  levelsQuery,
  settingsQuery,
  titleOf,
} from '../social/queries.js';
import { callsQuery } from './queries.js';
import { startRinging } from './ringtone.js';
import { join, useVoice, type VoicePlace } from './voice.js';

/** Calls that ring for the person right now, unless they do not want to be disturbed. */
export function Ringing({ selfId }: { selfId: string }) {
  const { data: calls = [] } = useQuery(callsQuery);
  const { data: conversations } = useQuery(conversationsQuery);
  const { data: settings } = useQuery(settingsQuery);
  const { data: levels } = useQuery(levelsQuery);
  const { data: people } = useQuery(friendsQuery);
  const placeId = useVoice(({ place }) => place?.id);
  // Not before it is known what the person wants.
  if (!conversations || !settings || !levels || !people || settings.chosenPresence === 'DND') {
    return null;
  }
  const ringing = calls.flatMap((call) => {
    const { conversationId, startedBy, ringsUntil } = call;
    const conversation = conversations.find(({ id }) => id === conversationId);
    const unwanted =
      levelFor(levels, { serverId: null, placeId: conversationId }) === 'NONE' ||
      people.blocked.some(({ id }) => id === startedBy.id);
    if (!ringsUntil || !conversation || unwanted || conversationId === placeId) return [];
    const isGroup = conversation.type === 'GROUP';
    const name = titleOf(conversation, selfId);
    return [{ call, isGroup, ringsUntil, place: { id: conversationId, serverId: null, name } }];
  });
  if (ringing.length === 0) return null;
  return (
    <div className="fixed top-5 right-5 z-40 w-80 space-y-3">
      {ringing.map((entry) => (
        <Ring key={entry.call.id} {...entry} />
      ))}
    </div>
  );
}

function Ring({
  call,
  isGroup,
  ringsUntil,
  place,
}: {
  call: Call;
  isGroup: boolean;
  ringsUntil: string;
  place: VoicePlace;
}) {
  const { id, startedBy } = call;
  const [over, setOver] = useState(false);
  const { name: caller } = startedBy;
  const { id: conversationId } = place;
  useEffect(() => {
    const timer = setTimeout(
      () => {
        setOver(true);
      },
      Date.parse(ringsUntil) - Date.now(),
    );
    return () => {
      clearTimeout(timer);
    };
  }, [ringsUntil]);
  useEffect(() => {
    if (over) return;
    show(`${caller} is calling`, null, () => {
      go({ to: 'conversation', id: conversationId });
    });
    return startRinging();
  }, [over, caller, conversationId]);
  const decline = useMutation({
    mutationFn: () => api({ method: 'POST', path: `/calls/${id}/decline` }),
  });
  if (over) return null;
  const answer = (camera: boolean) => {
    go({ to: 'conversation', id: conversationId });
    join(place, { camera });
  };
  return (
    <section
      role="alertdialog"
      aria-label={`${caller} is calling`}
      className="bg-penumbra border-line rounded-2xl border p-5 shadow-2xl"
    >
      <div className="flex items-center gap-3.5">
        <span className="shadow-corona/60 rounded-full shadow-[0_0_24px_2px]">
          <Avatar
            name={caller}
            color={startedBy.accentColor}
            picture={startedBy.avatar}
            className="size-12 text-base"
          />
        </span>
        <div className="min-w-0">
          <p className="truncate text-base font-semibold">{caller}</p>
          <p className="text-muted truncate">
            {isGroup ? `is calling ${place.name}` : 'is calling you'}
          </p>
        </div>
      </div>
      {decline.error && (
        <p role="alert" className="text-flare mt-3">
          {decline.error.message}
        </p>
      )}
      <div className="mt-4 flex gap-2">
        <Button
          className="grow"
          onClick={() => {
            answer(false);
          }}
        >
          <Phone size={16} aria-hidden />
          Answer
        </Button>
        <Button
          variant="quiet"
          onClick={() => {
            answer(true);
          }}
        >
          With camera
        </Button>
        <Button
          variant="danger"
          aria-label="Decline"
          title="Decline"
          className="px-3"
          disabled={decline.isPending}
          onClick={() => {
            decline.mutate();
          }}
        >
          <PhoneOff size={16} aria-hidden />
        </Button>
      </div>
    </section>
  );
}
