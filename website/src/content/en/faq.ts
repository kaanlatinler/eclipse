export const faq = {
  meta: {
    title: 'FAQ',
    description:
      'Answers about Eclipse: installing, accounts, messages, voice and video, privacy and troubleshooting.',
  },
  title: 'Questions, answered plainly',
  search: 'Search the questions',
  clear: 'Clear search',
  count: (n: number) => (n === 1 ? '1 question' : `${n} questions`),
  none: (query: string) => `Nothing found for “${query}”.`,
  noneHelp: 'Try another word, or go to support.',
  categories: [
    {
      id: 'general',
      name: 'General',
      items: [
        {
          id: 'what',
          q: 'What is Eclipse?',
          a: 'A desktop app for communities, gaming groups and teams. It has servers with text and voice channels, direct messages, video calls and screen sharing.',
        },
        {
          id: 'platforms',
          q: 'Which systems does it run on?',
          a: 'It is built for Windows, macOS and Linux. The download page shows which installers are available right now. There is no mobile app and no web version.',
        },
        {
          id: 'group-size',
          q: 'How many people fit in a call?',
          a: 'A voice channel takes up to 99 people, or fewer if the server sets a limit. Group conversations have up to ten members.',
        },
        {
          id: 'bots',
          q: 'Are there bots or integrations?',
          a: 'No. Eclipse has none at the moment.',
        },
      ],
    },
    {
      id: 'installation',
      name: 'Installation',
      items: [
        {
          id: 'where',
          q: 'Where can I download it?',
          a: 'Only on the download page of this website. If a system says “Not available yet”, there is no installer for it.',
        },
        {
          id: 'requirements',
          q: 'What does my computer need?',
          a: 'Windows 10 or later, macOS 13 or later, or a current Ubuntu, Debian or Fedora. On Windows and Linux it has to be a 64-bit x64 processor. Macs work with Intel and Apple silicon.',
        },
        {
          id: 'updates',
          q: 'How do I get updates?',
          a: 'Eclipse looks for new versions by itself and loads them in the background. A new one starts the next time you open the app, or right away if you ask for it.',
        },
        {
          id: 'admin',
          q: 'Do I need administrator rights?',
          a: 'Not on Windows. The setup installs Eclipse for your account only.',
        },
      ],
    },
    {
      id: 'accounts',
      name: 'Accounts',
      items: [
        {
          id: 'create',
          q: 'How do I create an account?',
          a: 'In the app, with an email address, a username and a password of at least ten characters. We send you a code to confirm the address.',
        },
        {
          id: 'rename',
          q: 'Can I change my name?',
          a: 'You can change your display name at any time, and use another nickname in each server. The username stays as you chose it.',
        },
        {
          id: 'devices',
          q: 'Can I use Eclipse on several computers?',
          a: 'Yes. Your account shows each device that is signed in, and you can sign out any of them from there.',
        },
        {
          id: 'delete',
          q: 'How do I delete my account?',
          a: 'In the app, under Your account. Servers you own have to be handed over or deleted first. Your email, password, profile and devices are erased. Messages you sent stay, from “Deleted user”.',
        },
        {
          id: 'two-factor',
          q: 'Is there two-factor authentication?',
          a: 'Not yet. Use a long password that you use nowhere else.',
        },
      ],
    },
    {
      id: 'messaging',
      name: 'Messaging',
      items: [
        {
          id: 'files',
          q: 'Which files can I send?',
          a: 'Pictures, MP4 and WebM video, MP3, OGG and WAV sound, PDF, ZIP, text and CSV files, and Word, Excel and PowerPoint documents. By default a file may have 25 MB, and a message can have ten.',
        },
        {
          id: 'edit',
          q: 'Can I edit or delete what I wrote?',
          a: 'Yes, both. An edited message is marked. If you delete a message, its files go with it.',
        },
        {
          id: 'search',
          q: 'How does search work?',
          a: 'It looks through a server or a conversation for whole words, the newest first. It only searches channels that you can see.',
        },
        {
          id: 'group',
          q: 'Who can add people to a group?',
          a: 'Only the person who owns it. New people see everything that was written before, and the app says so.',
        },
      ],
    },
    {
      id: 'voice',
      name: 'Voice and video',
      items: [
        {
          id: 'channel-call',
          q: 'What is the difference between a voice channel and a call?',
          a: 'A voice channel is always there. You go in and out as you like, and nothing rings. A call belongs to a conversation and rings for the others.',
        },
        {
          id: 'quality',
          q: 'How good is the picture?',
          a: 'Cameras send 720p by default. You can choose 1080p in the settings, or less for a slow connection.',
        },
        {
          id: 'sound',
          q: 'Can I share the sound of my computer?',
          a: 'No. A shared screen has no sound at the moment.',
        },
        {
          id: 'ptt',
          q: 'Does push to talk work in games?',
          a: 'Not yet. It works while the window of Eclipse is in front. What does work everywhere is the key that mutes and unmutes you.',
        },
      ],
    },
    {
      id: 'privacy',
      name: 'Privacy and security',
      items: [
        {
          id: 'encryption',
          q: 'Are messages and calls end-to-end encrypted?',
          a: 'No. Every connection is encrypted on its way, but the server can read messages, and whoever runs it could listen to calls. Don’t send anything through Eclipse that this would be a problem for.',
        },
        {
          id: 'recording',
          q: 'Are calls recorded?',
          a: 'No. Eclipse has no feature that records calls. As anywhere, somebody in the call could record it with another program.',
        },
        {
          id: 'contact',
          q: 'Who can write to me?',
          a: 'You decide: everyone, people from your servers, friends or nobody. The same goes for friend requests, your presence and your profile.',
        },
        {
          id: 'block',
          q: 'What happens when I block somebody?',
          a: 'They can’t write to you, call you, mention you or invite you any more, and neither can you them. In shared servers their messages are folded away. They aren’t told.',
        },
        {
          id: 'reports',
          q: 'Who sees my reports?',
          a: 'You choose: the moderators of the server, or the people who run Eclipse. Moderators see the message and the reason, but not your name.',
        },
      ],
    },
    {
      id: 'troubleshooting',
      name: 'Troubleshooting',
      items: [
        {
          id: 'not-heard',
          q: 'Why can’t anybody hear me?',
          a: 'Look at the microphone at the bottom of the window: red means muted. Then test your microphone under Your account, Voice and video.',
        },
        {
          id: 'blocked-network',
          q: 'Why can I write but not talk?',
          a: 'Your network probably blocks voice traffic. Many offices and schools do. Try another one.',
        },
        {
          id: 'sign-in-again',
          q: 'Why do I have to sign in each time on Linux?',
          a: 'Eclipse saves your session only if your system has a keyring that can encrypt it. Install one, such as GNOME Keyring.',
        },
        {
          id: 'no-code',
          q: 'Why don’t I get a code by email?',
          a: 'Look in the spam folder first, then ask for another one. Only the newest code works.',
        },
      ],
    },
  ],
};
