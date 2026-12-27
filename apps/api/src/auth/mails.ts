import type { Mail } from '../mail/mail.service.js';

const IGNORE = 'If this wasn’t you, ignore this email. Nothing changes without the code.';

export const mails = {
  verify: (to: string, username: string, code: string): Mail => ({
    to,
    subject: 'Verify your email for Eclipse',
    text: `Your code is ${code}

Enter it in Eclipse to finish creating the account “${username}”. It works for 24 hours.

If you didn’t create this account, ignore this email. The account can’t be used without the code.`,
  }),

  alreadyRegistered: (to: string, username: string): Mail => ({
    to,
    subject: 'You already have an Eclipse account',
    text: `Someone tried to create an Eclipse account with this address. It already belongs to your account “${username}”.

If that was you, sign in with this address, or choose “Forgot password” in Eclipse. If not, you don’t need to do anything.`,
  }),

  resetPassword: (to: string, code: string): Mail => ({
    to,
    subject: 'Reset your Eclipse password',
    text: `Your code is ${code}

Enter it in Eclipse to choose a new password. It works for 30 minutes.

${IGNORE}`,
  }),

  confirmNewEmail: (to: string, code: string): Mail => ({
    to,
    subject: 'Confirm your new email for Eclipse',
    text: `Your code is ${code}

Enter it in Eclipse to use this address for your account. It works for one hour.

${IGNORE}`,
  }),

  passwordChanged: (to: string): Mail => ({
    to,
    subject: 'Your Eclipse password was changed',
    text: `The password of your Eclipse account was just changed, and other devices were signed out.

If this wasn’t you, choose “Forgot password” in Eclipse now to take your account back.`,
  }),

  suspended: (to: string, username: string, reason: string): Mail => ({
    to,
    subject: 'Your Eclipse account was suspended',
    text: `The people who run this Eclipse service suspended your account “${username}”. You can’t sign in, and nobody can reach you there.

They gave this reason:

${reason}`,
  }),

  serverRemoved: (to: string, server: string, reason: string): Mail => ({
    to,
    subject: 'Your Eclipse server was removed',
    text: `The people who run this Eclipse service deleted your server “${server}”, with its channels and messages.

They gave this reason:

${reason}`,
  }),

  reinstated: (to: string, username: string): Mail => ({
    to,
    subject: 'Your Eclipse account is open again',
    text: `The suspension of your account “${username}” has ended. You can sign in again.`,
  }),

  emailChanged: (to: string, newEmail: string): Mail => ({
    to,
    subject: 'Your Eclipse email was changed',
    text: `Your Eclipse account now uses ${mask(newEmail)} instead of this address.

If this wasn’t you, someone knows your password. Contact the people who run this Eclipse service.`,
  }),
};

function mask(email: string): string {
  const at = email.lastIndexOf('@');
  return `${email.slice(0, 1)}•••${email.slice(at)}`;
}
