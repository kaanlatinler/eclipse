import type { ShotName } from '@/lib/shots';

export const home = {
  meta: {
    title: 'Eclipse: desktop communication platform for communities',
    description:
      'Eclipse is a desktop app for communities, gaming groups and teams. Text channels, voice, video calls and screen sharing in one window.',
  },
  hero: {
    title: 'Your whole community, in one window.',
    text: 'Eclipse is a desktop app for communities, gaming groups and teams. Write, talk, turn on a camera or share your screen, without going anywhere else.',
    alt: 'The Eclipse app. Four people with their cameras on in the voice channel Bridge. A gold frame marks Tomás, who is speaking. On the left are the servers and channels of the community Low Orbit.',
  },
  tour: {
    title: 'You always know where you are',
    text: 'Four areas, always in the same place. Pick one to see what it does.',
    alt: 'A text channel called friday-raid, with messages, a hand-drawn map and the list of members.',
    areas: [
      {
        name: 'Servers',
        text: 'One for each community you belong to. A dot says that something is new, a number that it is meant for you.',
      },
      {
        name: 'Channels',
        text: 'Text, announcements and voice, sorted into categories. You see who is in a voice channel before you join.',
      },
      {
        name: 'Conversation',
        text: 'Messages with replies, reactions, pins and files. Pictures open right where they were sent.',
      },
      {
        name: 'Members',
        text: 'Who is here, who is away, and what they say they are up to.',
      },
    ],
  },
  features: {
    title: 'What’s in it',
    more: 'See all features',
    items: [
      {
        name: 'Servers',
        text: 'A home for each community, with a name, a picture and as many channels as it needs.',
        shot: 'servers-detail' as ShotName,
        alt: 'The channel list of the server Low Orbit, next to the pictures of two other servers.',
      },
      {
        name: 'Text messages',
        text: 'Reply, react, pin, edit and mention. Search finds what was said weeks ago.',
        shot: 'text-detail' as ShotName,
        alt: 'A message with a picture of a map, reactions below it, and two answers.',
      },
      {
        name: 'Voice channels',
        text: 'Rooms that are always open. Click one and you’re in, no ringing and no link.',
        shot: 'occupants-detail' as ShotName,
        alt: 'The voice channel Bridge with the four people who are in it.',
      },
      {
        name: 'Video calls',
        text: 'Turn on your camera in any voice channel, or call one person or a group.',
        shot: 'call-detail' as ShotName,
        alt: 'A video call between two people above their conversation.',
      },
      {
        name: 'Screen sharing',
        text: 'Show a whole screen or one window. It takes the large spot for everybody at once.',
        shot: 'screen-detail' as ShotName,
        alt: 'A shared screen with a map, and the cameras of four people below it.',
      },
      {
        name: 'Direct messages',
        text: 'Write to one person, or start a group of up to ten.',
        shot: 'direct-detail' as ShotName,
        alt: 'A conversation between Aylin and Mira about a plan for Friday.',
      },
      {
        name: 'Friends',
        text: 'Add people by username, see who is online, and decide who may ask you.',
        shot: 'friends-detail' as ShotName,
        alt: 'The friends page with one open request and a list of friends.',
      },
      {
        name: 'Roles and permissions',
        text: 'Seventeen permissions, granted by role and adjusted for each channel.',
        shot: 'role-detail' as ShotName,
        alt: 'The permissions of a role as a list of checkboxes.',
      },
      {
        name: 'File sharing',
        text: 'Send pictures, video, sound, documents and archives, up to ten files in a message.',
        shot: 'file-detail' as ShotName,
        alt: 'A message with the file friday-plan.txt, ready to download.',
      },
      {
        name: 'Desktop notifications',
        text: 'Hear about mentions, answers and calls. Set each server, channel and conversation on its own.',
        shot: 'notifications-detail' as ShotName,
        alt: 'The notifications page with a mention and a friend request.',
      },
    ],
  },
  voice: {
    title: 'Gold means live',
    text: 'One color in Eclipse has one job. Whoever speaks gets a gold frame. A camera or a screen that is on turns gold. One look at the window and you know what others can hear and see.',
    layouts: [
      {
        name: 'Shared screen',
        text: 'The screen gets the space, and everybody else stays in view below it.',
        shot: 'screen' as ShotName,
        small: 'stage-detail' as ShotName,
        alt: 'Jonas shares a map. Four cameras are in a row below it, and a gold frame marks Tomás.',
      },
      {
        name: 'Grid',
        text: 'Everybody at the same size.',
        shot: 'grid' as ShotName,
        small: 'grid-detail' as ShotName,
        alt: 'Four people in a grid of two by two, with a gold frame around Tomás.',
      },
      {
        name: 'Speaker',
        text: 'Whoever is talking is large. Or click somebody to keep them there.',
        shot: 'speaker' as ShotName,
        small: 'speaker-detail' as ShotName,
        alt: 'Tomás is shown large while he speaks, with three people in a row below.',
      },
    ],
    layoutsLabel: 'Layout of the call',
    controlsTitle: 'Always at the bottom of the window',
    controls: [
      { icon: 'microphone', name: 'Microphone', text: 'Mute, or hold a key to talk' },
      { icon: 'headphones', name: 'Hearing', text: 'Stop hearing the others for a moment' },
      { icon: 'camera', name: 'Camera', text: 'Up to 1080p, and off until you turn it on' },
      { icon: 'screen', name: 'Screen', text: 'One window or everything' },
      { icon: 'leave', name: 'Leave', text: 'And the microphone closes with you' },
    ] as const,
  },
  community: {
    title: 'Hand out keys, not the whole house',
    text: 'A community grows when more than one person can look after it. In Eclipse you decide what each of them may do, and where.',
    points: [
      {
        name: 'Servers',
        text: 'Start one in a few seconds. It belongs to you until you hand it to somebody else.',
      },
      {
        name: 'Channels',
        text: 'Open to all, or hidden from everybody but the crew. Hidden channels don’t show up at all.',
      },
      {
        name: 'Roles',
        text: 'Nobody can give away more than they have themselves, or act on somebody above them.',
      },
      {
        name: 'Moderation',
        text: 'Members report, moderators decide, and a log keeps track of what they did.',
      },
      {
        name: 'Invitations',
        text: 'A code that ends after a day or a month, or after a number of people. Or never.',
      },
    ],
    roleAlt: 'The settings of the role Crew lead, with a color and a list of permissions.',
    channelAlt: 'Settings that hide the channel crew-leads from ordinary members.',
  },
  desktop: {
    title: 'An app, not another tab',
    text: 'Eclipse runs on your computer, outside of the browser. That is why it can do what a tab can’t.',
    keysLabel: 'Control, Shift and M',
    keys: ['Ctrl', 'Shift', 'M'],
    keysText:
      'Mutes you anywhere in Eclipse. Choose keys of your own to do it from any program, also when Eclipse is in the background.',
    points: [
      {
        name: 'Stays when you close the window',
        text: 'Eclipse can go on in the tray, so calls continue and messages arrive.',
      },
      {
        name: 'Tells you what matters',
        text: 'Notifications of your operating system, with or without the text of the message.',
      },
      {
        name: 'Keeps your sign-in safe',
        text: 'It is encrypted with the keyring of your system, never stored as plain text.',
      },
      {
        name: 'Goes where you type',
        text: 'Ctrl K jumps to any server, channel or person. Every place can be reached by keyboard.',
      },
    ],
    platforms: 'Made for desktop computers. There is no mobile app and no web version.',
  },
  download: {
    title: (version: string) => `Eclipse ${version} is ready for your desktop`,
    text: 'Choose your system. The download page has requirements and checksums.',
    notYetTitle: 'Waiting for its first release',
    notYetText:
      'Eclipse is built and tested on all three systems. Installers appear here as soon as they are published, and not before.',
    details: 'Requirements and installation',
    follow: 'Follow the releases on GitHub',
  },
  faq: {
    title: 'Good to know',
    all: 'All questions',
    ids: ['what', 'platforms', 'encryption', 'group-size'],
  },
  final: {
    title: 'It happens when everyone lines up.',
    text: 'Bring your people. Eclipse has the room.',
  },
};
