import type { Person } from '@eclipse/shared';
import type { Prisma } from '../generated/prisma/client.js';

/** What `presentPerson` needs. */
export const PERSON = {
  id: true,
  username: true,
  profile: { select: { displayName: true, accentColor: true, avatarFileId: true } },
} satisfies Prisma.UserSelect;
export type StoredPerson = Prisma.UserGetPayload<{ select: typeof PERSON }>;

export function presentPerson({ id, username, profile }: StoredPerson, nickname?: string): Person {
  return {
    id,
    username,
    name: nickname ?? profile?.displayName ?? username,
    accentColor: profile?.accentColor ?? null,
    avatar: profile?.avatarFileId ?? null,
  };
}
