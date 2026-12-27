export const features = {
  meta: {
    title: 'Features',
    description:
      'Servers, text channels, voice chat, video calls, screen sharing, direct messages, roles and moderation. Everything the Eclipse desktop app does.',
  },
  title: 'Everything Eclipse does, shown as it is',
  text: 'No mock-ups. These are pictures of the app, and what they show works.',
  jump: 'On this page',
  community: {
    name: 'Community',
    title: 'Build the place first, then invite people',
    text: 'A server starts with a name. Add categories, text channels, voice channels, and announcement channels that only your team writes in. Give it a picture, put everything in the order you like, and change it whenever you want.',
    channelsAlt:
      'The channels of a server: news, general and more, with four people in a voice channel.',
    invitationsAlt: 'The page for invitations, with a time limit and a number of people to choose.',
    notes: [
      {
        name: 'Invitations with an end',
        text: 'Set how long a code works and how many people may use it. Revoke it at any time.',
      },
      {
        name: 'Links that open the app',
        text: 'An eclipse:// link shows the invitation. Joining always takes a click.',
      },
      {
        name: 'Limits for voice channels',
        text: 'Give a channel a number of seats, from one to ninety-nine.',
      },
    ],
  },
  messages: {
    name: 'Messages',
    title: 'Conversations that hold together',
    text: 'Answers show what they answer. Reactions save a hundred small messages. And when you come back, a line marks where you stopped reading.',
    alt: 'The search panel next to a channel, with one result for the word bridge.',
    list: [
      'Reply, edit and delete',
      'Reactions with any emoji',
      'Pinned messages',
      'Mentions for one person or everyone',
      'Bold text, code and code blocks',
      'Previews of links',
      'Drafts that stay in each channel',
      'Up to ten files in a message',
      'Search in a server or a conversation',
    ],
  },
  voice: {
    name: 'Voice',
    title: 'Walk in, say hello, walk out',
    text: 'A voice channel is a room, not a call. You see who is there before you go in. You stay in it while you read somewhere else in Eclipse, and it comes back by itself if your connection drops.',
    alt: 'Settings for microphone, speaker, camera, noise and push to talk.',
    notes: [
      {
        name: 'Try it before you talk',
        text: 'Test your microphone and camera in the settings, also during a call.',
      },
      { name: 'Quiet rooms', text: 'Background noise is filtered, unless you turn that off.' },
      {
        name: 'Push to talk',
        text: 'Choose a key. Others hear you only while you hold it, as long as Eclipse is in front.',
      },
    ],
  },
  video: {
    name: 'Video',
    title: 'Faces, when you want them',
    text: 'Every voice channel and every call can have cameras. Choose 720p or 1080p, switch between a grid and the speaker, or click somebody to keep them large.',
    alt: 'Tomás large in the speaker view, with three more people below.',
  },
  screen: {
    name: 'Screen sharing',
    title: 'Look at the same thing',
    text: 'Pick a screen or a single window from small previews. Nothing is recorded before you choose, and each choice counts once. Shared screens come without the sound of your computer.',
    alt: 'A map that Jonas shares, and four cameras in a row below it.',
  },
  people: {
    name: 'Friends',
    title: 'Your friends list is yours',
    text: 'Add people by username. Then decide who else may knock: everyone, people from your servers, friends or nobody. The same choice applies to messages, to your presence and to your profile.',
    alt: 'The friends page, with a request from Henrik and four friends who are online.',
    block:
      'Blocking works in both directions, for messages, calls, mentions and invitations. The other person isn’t told.',
  },
  direct: {
    name: 'Direct messages',
    title: 'Smaller rooms for smaller talks',
    text: 'Write to one person or make a group of up to ten. Both have everything that channels have, and a call is one click away.',
    ringAlt: 'Aylin is calling. Buttons to answer, to answer with camera, and to decline.',
    groupAlt: 'A group conversation called Birthday for Jonas.',
  },
  security: {
    name: 'Security',
    title: 'Clear about what is protected, and what isn’t',
    text: 'Every action is checked on the server, whatever the app shows. Whoever may not see a channel doesn’t learn that it exists.',
    facts: [
      {
        name: 'Sign-in',
        text: 'Passwords are hashed with Argon2id. You see every device that is signed in, and can end each session.',
      },
      {
        name: 'Permissions',
        text: 'Seventeen of them, by role, with exceptions for each category and channel.',
      },
      {
        name: 'Reports',
        text: 'Report to the moderators of a server or past them, to the people who run Eclipse. Moderators see what was reported, not by whom.',
      },
      {
        name: 'Files',
        text: 'Type and content have to match. Downloads go only to people who can see the message.',
      },
      {
        name: 'Encryption',
        text: 'Connections are encrypted. Messages and calls are not end-to-end encrypted, so whoever runs the server could read or hear them.',
      },
    ],
    more: 'Read the technical description',
    reportsAlt:
      'A report about spam, with buttons to show the message, delete it or close the report.',
    logAlt: 'The moderation log, with changes to roles and channels.',
  },
  desktop: {
    name: 'Desktop',
    title: 'At home on your desktop',
    text: 'The window remembers its place. Everything has a key.',
    switcherAlt: 'The switcher with matching people, pages, servers and channels for the letter a.',
    shortcuts: [
      { keys: ['Ctrl', 'K'], does: 'Go to a server, channel or person' },
      { keys: ['Ctrl', 'F'], does: 'Search the messages here' },
      { keys: ['Alt', '↓'], does: 'Next channel or conversation' },
      { keys: ['Ctrl', 'Shift', 'M'], does: 'Mute or unmute yourself' },
      { keys: ['Ctrl', 'Shift', 'D'], does: 'Stop or start hearing others' },
      { keys: ['Ctrl', '/'], does: 'Show all shortcuts' },
    ],
    mac: 'On a Mac, use Command instead of Ctrl.',
    list: [
      'Goes on in the tray',
      'Starts with your computer, if you like',
      'Mute key that works in any program',
      'Compact view for more on the screen',
      'Do not disturb, idle and invisible',
      'Unread count on the app icon',
    ],
  },
};
