export interface Changes {
  summary: string;
  added?: readonly string[];
  improved?: readonly string[];
  fixed?: readonly string[];
  /** Changes that people have to do something about. */
  breaking?: readonly string[];
}

/** By version. Dates and files are in `config/releases.ts`. */
export const changelog: Record<string, Changes> = {
  '0.1.0': {
    summary: 'The first version. It is complete, and is being prepared for its public release.',
    added: [
      'Accounts with email confirmation, password reset, and a list of devices that are signed in',
      'Servers with categories, text, announcement and voice channels',
      'Roles with seventeen permissions, and exceptions for each category and channel',
      'Invitations with a time limit and a number of uses',
      'Messages with replies, reactions, pins, mentions, files, link previews and search',
      'Friends, blocking, and privacy settings for requests, messages, presence and profile',
      'Direct messages and groups of up to ten people',
      'Voice channels, and calls between two people or in a group',
      'Cameras in up to 1080p, with a grid and a speaker view',
      'Sharing of a screen or a single window',
      'Notifications of the operating system, with settings for each place',
      'Reports, a moderation log, and tools for moderators',
      'Tray, global mute key, start with the computer, keyboard shortcuts and a compact view',
    ],
  },
};
