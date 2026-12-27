/**
 * The legal texts. A name in braces is a detail from `config/legal.ts`, and shows as a marked gap
 * as long as it is unknown. What the texts say about the app follows docs/SECURITY.md and
 * docs/DATABASE.md. Change both together.
 */
interface LegalText {
  meta: { title: string; description: string };
  title: string;
  intro: string;
  sections: { id: string; title: string; text: string[]; list?: string[] }[];
}

export const legalPage = {
  draft: 'Draft, not in force',
  draftText: (missing: number) =>
    missing > 0
      ? `This text describes how Eclipse works today. It has not been reviewed by a lawyer, and ${missing} ${missing === 1 ? 'detail' : 'details'} marked below must be confirmed before it applies.`
      : 'This text has not been reviewed by a lawyer yet.',
  effective: (date: string) => `In force since ${date}`,
  contents: 'Contents',
  gaps: {
    operator: 'name and legal form of the operator',
    address: 'postal address',
    privacyEmail: 'email address for privacy questions',
    processors: 'hosting, storage and email providers, with their countries',
    backupRetention: 'how long backups are kept',
    logRetention: 'how long access logs are kept',
    minimumAge: 'minimum age',
    governingLaw: 'applicable law and place of jurisdiction',
    effectiveDate: 'effective date',
  },
  toConfirm: 'To be confirmed',
};

export const privacy: LegalText = {
  meta: {
    title: 'Privacy Policy',
    description: 'What data Eclipse stores, why, for how long, and who can see it.',
  },
  title: 'Privacy Policy',
  intro: 'What Eclipse stores, why, for how long, and who can see it.',
  sections: [
    {
      id: 'responsible',
      title: 'Who is responsible',
      text: [
        'Eclipse is operated by {operator}, {address}. For questions about your data, write to {privacyEmail}.',
      ],
    },
    {
      id: 'website',
      title: 'This website',
      text: [
        'This website sets no cookies, uses no analytics and loads nothing from other companies. The web server may keep access logs with IP address, time and requested page, to keep the site running and safe. They are kept for {logRetention}.',
        'Links to GitHub lead to a service with its own privacy policy.',
      ],
    },
    {
      id: 'account',
      title: 'Your account in the app',
      text: ['To run your account, Eclipse stores:'],
      list: [
        'your email address, username and a hash of your password. The password itself is never stored',
        'what you add to your profile: display name, picture, color, status and a text about you',
        'your settings, friends, open friend requests and blocks',
        'the name, operating system and app version of each device that is signed in',
      ],
    },
    {
      id: 'content',
      title: 'What you write, send and say',
      text: [
        'Messages, reactions and files are stored on the server so that the people you share them with can read them. They are not end-to-end encrypted. The operator is technically able to access them.',
        'Voice, video and shared screens pass through a media server while they happen. The connection is encrypted between your computer and that server. Eclipse has no feature that records them.',
        'If a message contains a link, the server opens the linked page to show a preview. The page sees the address of the server, not yours.',
      ],
    },
    {
      id: 'security',
      title: 'Security and moderation',
      text: [
        'Sign-ins, failed attempts, and changes of password or email are recorded with the IP address, to protect accounts. These records are deleted after 180 days.',
        'If you report a message, a copy of its text is kept with the report. Moderators do not see who sent the report. The people who run Eclipse do, for reports that are sent to them. Closed reports are deleted after 180 days.',
        'The operator’s administrators see names, reported content and security records. They cannot open servers or conversations through their tools.',
      ],
    },
    {
      id: 'computer',
      title: 'What stays on your computer',
      text: [
        'The app keeps your sign-in there, encrypted with the keyring of your system, and settings such as your chosen microphone. Crash reports stay there and are not sent.',
        'Microphone and camera open only for a call or a test that you start. A screen is captured only after you choose it.',
      ],
    },
    {
      id: 'recipients',
      title: 'Who receives data',
      text: [
        'Other people see what you share with them, and as much of your profile and presence as your privacy settings allow. Usernames are visible to everybody who shares a place with you.',
        'The following companies process data for the operator: {processors}. Eclipse has no advertising.',
      ],
    },
    {
      id: 'retention',
      title: 'How long data is kept',
      text: ['Most data stays until you delete it or your account. In particular:'],
      list: [
        'An account whose address is not confirmed is deleted after 7 days',
        'Notifications are kept for 90 days',
        'If you delete a message, its text is erased and its files are deleted',
        'If you delete your account, email, password, profile, devices and sessions are erased. Your messages stay in their places, from “Deleted user”',
        'Backups contain deleted data for some time longer. They are kept for {backupRetention}',
      ],
    },
    {
      id: 'rights',
      title: 'Your rights',
      text: [
        'You can change your profile and settings and delete your account in the app. Depending on where you live, the law may give you more rights, such as access to your data, correction, deletion, a copy, or a complaint to an authority. Write to {privacyEmail} to use them.',
      ],
    },
    {
      id: 'changes',
      title: 'Changes',
      text: [
        'If this policy changes, the new text appears here with its date. Effective date: {effectiveDate}.',
      ],
    },
  ],
};

export const terms: LegalText = {
  meta: {
    title: 'Terms of Service',
    description:
      'The rules for using Eclipse, what you can expect from us and what we expect from you.',
  },
  title: 'Terms of Service',
  intro: 'The rules for using Eclipse: what you can expect, and what is expected of you.',
  sections: [
    {
      id: 'parties',
      title: 'Between whom this applies',
      text: [
        'These terms apply between you and {operator}, {address}, as the operator of Eclipse. They cover the desktop app and the service behind it.',
      ],
    },
    {
      id: 'service',
      title: 'What Eclipse is',
      text: [
        'Eclipse is a desktop app for messages, voice, video and screen sharing in communities and between people. It is at an early stage. Features can change, and the service may be interrupted.',
        'Eclipse is not a replacement for emergency calls.',
      ],
    },
    {
      id: 'account',
      title: 'Your account',
      text: [
        'You have to be at least {minimumAge} to use Eclipse. Give an email address that is yours, keep your password to yourself, and tell us if somebody else uses your account.',
        'You can delete your account in the app at any time.',
      ],
    },
    {
      id: 'conduct',
      title: 'What is not allowed',
      text: ['You may not use Eclipse to:'],
      list: [
        'harass, threaten or incite hatred against people',
        'send spam, deceive people or pretend to be somebody else',
        'share content that is illegal or violates the rights of others, or any sexual content that involves minors',
        'spread malware, or attack or overload the service or its users',
        'get around blocks, bans or suspensions',
      ],
    },
    {
      id: 'content',
      title: 'What you share',
      text: [
        'What you write and send stays yours. You allow the operator to store it, transmit it and show it to the people you share it with, as far as the service needs that.',
        'You are responsible for what you share, and need the right to share it.',
      ],
    },
    {
      id: 'servers',
      title: 'Servers of others',
      text: [
        'Servers are run by the people who own them. They can set rules of their own, remove messages, and exclude members. They act for themselves, not for the operator.',
      ],
    },
    {
      id: 'measures',
      title: 'If somebody breaks the rules',
      text: [
        'The operator can delete reported content, suspend accounts and delete servers. The person concerned is told the reason by email. To object, write to {privacyEmail}.',
      ],
    },
    {
      id: 'liability',
      title: 'Liability',
      text: [
        'Limits of liability depend on the law that applies and have to be written by a lawyer. Until then, this section makes no statement, and the law applies as it is.',
      ],
    },
    {
      id: 'law',
      title: 'Law and changes',
      text: [
        'Applicable law and place of jurisdiction: {governingLaw}. If these terms change, the new text appears here with its date. Effective date: {effectiveDate}.',
      ],
    },
  ],
};
