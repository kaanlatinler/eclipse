export const download = {
  meta: {
    title: 'Download',
    description:
      'Download Eclipse for Windows, macOS and Linux. Versions, system requirements, installation and checksums.',
  },
  title: 'Get Eclipse',
  text: (version: string, date: string) => `Version ${version}, released on ${date}.`,
  notYet: {
    title: 'No public release yet',
    text: (version: string) =>
      `Version ${version} is finished and runs in our tests on Windows, macOS and Linux. Its installers are not published, so there is nothing to download today. This page shows them the moment they are.`,
    follow: 'Follow the releases on GitHub',
    changes: (version: string) => `See what version ${version} brings`,
  },
  platforms: 'Systems',
  requires: 'Needs',
  orLater: 'or later',
  current: 'in versions that are still supported',
  processor: 'Processor',
  formats: 'Installer',
  size: 'Size',
  checksum: 'SHA-256',
  notes: 'Release notes',
  processors: {
    windows: { x64: '64-bit (x64)', arm64: 'ARM (arm64)' },
    macos: { arm64: 'Apple silicon', x64: 'Intel' },
    linux: { x64: '64-bit (x64)', arm64: 'ARM (arm64)' },
  },
  formatNames: {
    exe: 'Setup program (.exe)',
    dmg: 'Disk image (.dmg)',
    AppImage: 'AppImage',
    deb: 'Debian package (.deb)',
  },
  needs: {
    title: 'What you need',
    items: [
      'A computer with Windows, macOS or Linux as listed above',
      'An internet connection. Voice and video also need a network that lets them through',
      'An email address, to confirm your account',
      'A microphone to talk, and a camera if you want to be seen',
    ],
  },
  install: {
    title: 'Installing',
    windows: [
      'Open the setup program.',
      'Choose a folder, or keep the one it suggests. It installs for your account only.',
      'Start Eclipse from the Start menu.',
    ],
    macos: [
      'Open the disk image.',
      'Drag Eclipse into your Applications folder.',
      'Start it. macOS asks for the microphone and camera when you first use them.',
    ],
    linux: [
      'With the AppImage: allow the file to be run, then open it.',
      'With the Debian package: run sudo apt install ./ followed by the name of the file.',
      'A keyring such as GNOME Keyring lets Eclipse keep you signed in.',
    ],
  },
  verify: {
    title: 'Check your download',
    text: 'Each installer has a checksum on this page. If yours is the same, the file is complete and unchanged. Only install files that you got from here.',
    commands: {
      windows: 'Get-FileHash .\\Eclipse-Setup.exe',
      macos: 'shasum -a 256 Eclipse.dmg',
      linux: 'sha256sum Eclipse.AppImage',
    },
  },
  older: 'Earlier versions are in the changelog.',
};

export const about = {
  meta: {
    title: 'About',
    description:
      'What Eclipse is, why it exists and how it is designed: a desktop communication platform for communities, made to be clear and calm.',
  },
  title: 'Named for the moment things line up',
  intro:
    'Eclipse is a desktop application for people who spend time together from different places: communities, gaming groups, teams and circles of friends. It brings their messages, voices, faces and screens into one window.',
  phases: {
    label: 'The mark of Eclipse in three phases',
    items: [
      { phase: 'apart', name: 'Apart', text: 'Everybody somewhere else.' },
      {
        phase: 'approaching',
        name: 'Approaching',
        text: 'The mark as you know it. Somebody is on the way.',
      },
      {
        phase: 'total',
        name: 'Total',
        text: 'Connected. The rim turns gold, because now something is live.',
      },
    ] as const,
  },
  sections: [
    {
      title: 'Why it exists',
      text: [
        'Talking to a group online often takes three programs: one to write, one to call, one to show something. Each has its own list of people, and each forgets what happened in the others.',
        'Eclipse puts all of it in one place that belongs to the community, so that a question, the call about it and the drawing that settles it stay together.',
      ],
    },
    {
      title: 'How it is designed',
      text: [
        'The surfaces are the shadow, and the text is moonlight. Violet marks what you can do. Gold marks what is live: a voice, a camera, a shared screen. No color is used for decoration, so each one can be trusted.',
        'Every button does something, and the app says plainly what went wrong when something did.',
      ],
    },
    {
      title: 'How it treats people',
      text: [
        'You decide who can reach you and what they see of you. Nobody is told that they were blocked. Moderators work with a log, and reports can go past them.',
        'Eclipse also says what it does not do. Calls and messages are not end-to-end encrypted, and we would rather say that here than have you find out.',
      ],
    },
    {
      title: 'Where it is going',
      text: [
        'Eclipse is young. The first version is complete and is being prepared for its public release. Next come signed installers, and an independent look at its security.',
        'It is made for the desktop, and that is where the work goes. We announce features when they work, not when we think of them.',
      ],
    },
  ],
};

export const community = {
  meta: {
    title: 'Community',
    description:
      'Where to follow and discuss Eclipse, how to contribute feedback, and the guidelines for everybody who uses it.',
  },
  title: 'Say what works and what doesn’t',
  text: 'Eclipse gets better when the people who use it talk to the people who make it. These are the places where that happens.',
  places: {
    title: 'Official places',
    server: {
      name: 'The Eclipse server',
      text: 'Meet other people who use Eclipse, inside of Eclipse.',
      action: 'Open the invitation',
      missing: 'Opens with the first public release.',
    },
    issues: {
      name: 'Issues',
      text: 'Report a bug or suggest something. You can see what others have written.',
      action: 'Go to the issues',
    },
    code: {
      name: 'Source code',
      text: 'Read how Eclipse is built and follow each change.',
      action: 'Open the repository',
    },
    email: { name: 'Email', text: 'For anything that should not be public.' },
    note: 'Only what is linked here is official. Anybody else who writes in the name of Eclipse is not us.',
  },
  guidelines: {
    title: 'Community guidelines',
    text: 'They apply in official places, and to everybody who uses Eclipse. Servers may add rules of their own.',
    items: [
      {
        name: 'Treat people as if they sat across the table',
        text: 'Disagree about the matter. Harassment, threats and hate are not a style of discussion.',
      },
      {
        name: 'No spam, no scams',
        text: 'Don’t advertise where nobody asked, and don’t pretend to be somebody else.',
      },
      {
        name: 'Keep illegal and violent content out',
        text: 'Sexual content that involves minors is never allowed, in any form.',
      },
      {
        name: 'Respect what is private',
        text: 'Don’t share addresses, pictures or conversations of others without their consent.',
      },
      {
        name: 'Look out for each other',
        text: 'If somebody seems to be in danger, contact local emergency services first. Then report the message.',
      },
    ],
    report:
      'To report a message, open its menu in the app. You choose whether the moderators of the server see it, or the people who run Eclipse.',
  },
  help: {
    title: 'Need help instead?',
    text: 'The support page has answers for installing, connecting and calling.',
    action: 'Go to support',
  },
};

export const support = {
  meta: {
    title: 'Support',
    description:
      'Help with installing Eclipse, connection problems, microphone, camera and screen sharing, and how to report a bug.',
  },
  title: 'When something doesn’t work',
  text: 'Most problems have a short answer. Find yours here, or report it below.',
  topics: 'Topics',
  faq: 'Read the frequently asked questions',
  guides: [
    {
      id: 'installation',
      title: 'Installing',
      items: [
        {
          problem: 'Windows or macOS warns about the installer',
          steps: [
            'Make sure that the file came from the download page.',
            'Compare its checksum with the one on that page.',
            'If they differ, delete the file and don’t open it.',
          ],
        },
        {
          problem: 'The AppImage doesn’t open',
          steps: [
            'Allow the file to be run: in its properties, or with chmod +x.',
            'If it still doesn’t start, use the Debian package on Ubuntu and Debian.',
          ],
        },
        {
          problem: 'I have to sign in after each start on Linux',
          steps: [
            'Eclipse keeps your session only if it can encrypt it.',
            'Install a keyring such as GNOME Keyring or KWallet, and unlock it.',
            'Sign in once more. From then on you stay signed in.',
          ],
        },
      ],
    },
    {
      id: 'connection',
      title: 'Connection and account',
      items: [
        {
          problem: 'Eclipse says that it is reconnecting',
          steps: [
            'Check whether other programs reach the internet.',
            'Wait a moment. Eclipse tries again by itself, and shows what you missed.',
            'If it goes on, restart the app and try a network without a VPN or proxy.',
          ],
        },
        {
          problem: 'The code for my account doesn’t arrive',
          steps: [
            'Look in the spam folder.',
            'Check the address for typing errors.',
            'Ask for another code. Only the newest one works.',
          ],
        },
        {
          problem: 'I have to wait before I can sign in',
          steps: [
            'After several wrong passwords Eclipse makes everybody wait, to stop guessing.',
            'Wait for the time that it shows.',
            'If you don’t remember the password, use “Forgot password”.',
          ],
        },
      ],
    },
    {
      id: 'audio-video',
      title: 'Voice, video and screen',
      items: [
        {
          problem: 'Others can’t hear me',
          steps: [
            'Look at the bar at the bottom. A red microphone means that you are muted.',
            'Open Your account, then Voice and video. Choose your microphone and press “Test microphone”.',
            'With push to talk, others hear you only while you hold the key and Eclipse is in front.',
            '“You can only listen here” means that your role may not speak in this channel. Ask a moderator.',
          ],
        },
        {
          problem: 'I can write but not join a call',
          steps: [
            'Your network probably blocks voice traffic, which is common at work and at school.',
            'Try another network, such as a phone hotspot.',
          ],
        },
        {
          problem: 'My camera stays dark',
          steps: [
            'Close other programs that use the camera.',
            'Choose it under Voice and video and press “Test camera”.',
            'On macOS, allow Eclipse in the privacy settings, under Camera.',
          ],
        },
        {
          problem: 'I can’t share my screen',
          steps: [
            'On macOS, allow Eclipse under Screen Recording, then restart it.',
            'On Linux with Wayland, the dialog of your desktop decides what can be shared.',
            'The sound of your computer is not shared. That is not a fault.',
          ],
        },
      ],
    },
    {
      id: 'known',
      title: 'Known limits',
      items: [
        {
          problem: 'Search doesn’t find part of a word',
          steps: ['Search looks for whole words. Put a phrase in quotes to find it as written.'],
        },
        {
          problem: 'Somebody is shown as online but isn’t',
          steps: ['If their connection broke, it takes up to 75 seconds until others see it.'],
        },
        {
          problem: 'A new name or picture isn’t visible to others',
          steps: ['They see it when they open the server or conversation again.'],
        },
      ],
    },
  ],
  bug: {
    title: 'Report a bug',
    text: 'Bugs are collected in public on GitHub. Look whether yours is there already, and add what you know.',
    include: 'What helps us',
    items: [
      'The version, which is under Your account, This computer',
      'Your operating system',
      'What you did, what you expected and what happened instead',
      'A picture, without private messages in it',
    ],
    action: 'Report a bug on GitHub',
    search: 'Search known bugs',
  },
  contact: {
    title: 'Contact',
    email: 'Write to us for anything about your account, or anything that should not be public.',
    missing:
      'There is no email address for support yet. It will be here before the first public release. Until then, use GitHub, and don’t post anything private there.',
    abuse:
      'To report a person, message or server, use the app. That way it reaches the right people with everything they need.',
  },
};

export const changelogPage = {
  meta: {
    title: 'Changelog',
    description: 'Every version of Eclipse: what is new, what got better and what was fixed.',
  },
  title: 'What changed, and when',
  text: 'Every version of Eclipse, the newest first.',
  unreleased: 'Not released yet',
  channels: { stable: 'Stable', beta: 'Beta' },
  kinds: { added: 'New', improved: 'Better', fixed: 'Fixed', breaking: 'Needs your attention' },
  download: 'Download this version',
};
