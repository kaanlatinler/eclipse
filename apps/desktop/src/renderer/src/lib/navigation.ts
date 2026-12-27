import { create } from 'zustand';

export type Destination =
  | { to: 'account' }
  /** Only for the people who run Eclipse. */
  | { to: 'administration' }
  | { to: 'friends' }
  | { to: 'notifications' }
  | { to: 'conversation'; id: string }
  | { to: 'server'; id: string; channelId?: string; messageId?: string };

/** Where the person is. Null is the first server, or how to get one. */
export const useNavigation = create<{ at: Destination | null; visit: number }>(() => ({
  at: null,
  /** Counts, so that going to another message of the same channel is a new arrival. */
  visit: 0,
}));

export function go(at: Destination | null): void {
  useNavigation.setState(({ visit }) => ({ at, visit: visit + 1 }));
}
