import type { ReactNode } from 'react';
import type { Contact, Person } from '@eclipse/shared';
import { Avatar, PRESENCE_LABELS } from '../components/avatar.js';
import { openProfile } from './profile.js';

/** Somebody in a list, with what can be done about them. */
export function PersonRow({
  person,
  note,
  children,
}: {
  person: Person | Contact;
  note?: string;
  children?: ReactNode;
}) {
  const contact = 'presence' in person ? person : null;
  return (
    <li className="hover:bg-penumbra -mx-3 flex min-h-14 items-center gap-3 rounded-lg px-3 py-2">
      <Avatar
        name={person.name}
        color={person.accentColor}
        picture={person.avatar}
        {...(contact && { presence: contact.presence })}
      />
      <div className="min-w-0 flex-1">
        <button
          type="button"
          className="block max-w-full truncate font-medium hover:underline"
          title={`@${person.username}`}
          onClick={() => {
            openProfile(person.id);
          }}
        >
          {person.name}
        </button>
        <p className="text-muted truncate text-xs">
          {note ??
            (contact
              ? [PRESENCE_LABELS[contact.presence], contact.customStatus].filter(Boolean).join(', ')
              : `@${person.username}`)}
        </p>
      </div>
      {children}
    </li>
  );
}
