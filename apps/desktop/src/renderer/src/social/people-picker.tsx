import { useState } from 'react';
import { type Person, userSearchSchema } from '@eclipse/shared';
import { useQuery } from '@tanstack/react-query';
import { Avatar } from '../components/avatar.js';
import { Field } from '../components/field.js';
import { useSettled } from '../lib/use-settled.js';
import { friendsQuery, peopleQuery } from './queries.js';

interface PeoplePickerProps {
  /** People who are not offered. */
  without?: readonly string[];
  chosen: readonly Person[];
  onChange: (chosen: Person[]) => void;
}

/** Friends at first. Searching also finds people from shared servers. */
export function PeoplePicker({ without = [], chosen, onChange }: PeoplePickerProps) {
  const [text, setText] = useState('');
  const { data: q } = userSearchSchema.shape.q.safeParse(useSettled(text));
  const friends = useQuery(friendsQuery);
  const found = useQuery({
    ...peopleQuery(q ?? ''),
    enabled: q !== undefined,
    placeholderData: (previous) => previous,
  });
  const people = (q ? found.data : friends.data?.friends) ?? [];
  const offered = [...chosen, ...people.filter(({ id }) => !chosen.some((one) => one.id === id))];
  const shown = offered.filter(({ id }) => !without.includes(id));
  return (
    <div>
      <Field
        label="Find people"
        type="search"
        autoFocus
        autoComplete="off"
        maxLength={48}
        value={text}
        hint="Friends, and people from your servers."
        onChange={({ target }) => {
          setText(target.value);
        }}
      />
      {found.error && <p role="alert">{found.error.message}</p>}
      {shown.length === 0 && (q ? found.isSuccess : friends.isSuccess) && (
        <p className="text-muted mt-4">
          {q ? 'Nobody you know has this name.' : 'You have no friends to choose from yet.'}
        </p>
      )}
      <ul aria-label="People" className="mt-3 max-h-64 space-y-0.5 overflow-y-auto">
        {shown.map((person) => {
          const checked = chosen.some(({ id }) => id === person.id);
          return (
            <li key={person.id}>
              <label className="hover:bg-raised flex items-center gap-3 rounded-lg px-2 py-1.5">
                <input
                  type="checkbox"
                  className="accent-violet size-4"
                  checked={checked}
                  onChange={() => {
                    onChange(
                      checked ? chosen.filter(({ id }) => id !== person.id) : [...chosen, person],
                    );
                  }}
                />
                <Avatar
                  name={person.name}
                  color={person.accentColor}
                  picture={person.avatar}
                  className="size-8 text-xs"
                />
                <span className="truncate font-medium">{person.name}</span>
                <span className="text-muted truncate text-xs">@{person.username}</span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
