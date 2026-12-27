import { networkOf, type ThrottleKey, type ThrottlePolicy } from '../throttle/throttle.service.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

const policy = (
  name: string,
  free: number,
  baseMs: number,
  maxMs: number,
  windowMs: number,
): ThrottlePolicy => ({ name, free, baseMs, maxMs, windowMs });

const LOGIN_PAIR = policy('login-pair', 5, 5 * SECOND, 15 * MINUTE, HOUR);
const LOGIN_NETWORK = policy('login-network', 30, 5 * SECOND, 15 * MINUTE, HOUR);
// Short waits only. A long one would let anybody lock somebody else out.
const LOGIN_ACCOUNT = policy('login-account', 20, 2 * SECOND, 30 * SECOND, HOUR);
const REGISTER_NETWORK = policy('register-network', 10, MINUTE, HOUR, HOUR);
const MAIL_PAIR = policy('mail-pair', 3, MINUTE, 6 * HOUR, 24 * HOUR);
// Protects an inbox from floods. Short waits, so a stranger cannot stop a password reset.
const MAIL_ADDRESS = policy('mail-address', 5, MINUTE, 10 * MINUTE, HOUR);
const MAIL_NETWORK = policy('mail-network', 10, MINUTE, HOUR, HOUR);
const CODE_ACCOUNT = policy('code-account', 10, 5 * SECOND, MINUTE, HOUR);
const CODE_NETWORK = policy('code-network', 30, 5 * SECOND, 15 * MINUTE, HOUR);
const CONFIRM_USER = policy('confirm-user', 5, 5 * SECOND, 15 * MINUTE, HOUR);
const REFRESH_NETWORK = policy('refresh-network', 300, SECOND, MINUTE, 10 * MINUTE);

/** What each operation counts against. */
export const throttleFor = {
  /** The first two are forgotten after a successful sign-in, the network is not. */
  login: (email: string, ip: string): [ThrottleKey, ThrottleKey, ThrottleKey] => [
    { policy: LOGIN_PAIR, subject: `${email} ${networkOf(ip)}` },
    { policy: LOGIN_ACCOUNT, subject: email },
    { policy: LOGIN_NETWORK, subject: networkOf(ip) },
  ],
  register: (ip: string): ThrottleKey[] => [{ policy: REGISTER_NETWORK, subject: networkOf(ip) }],
  mail: (email: string, ip: string): ThrottleKey[] => [
    { policy: MAIL_PAIR, subject: `${email} ${networkOf(ip)}` },
    { policy: MAIL_ADDRESS, subject: email },
    { policy: MAIL_NETWORK, subject: networkOf(ip) },
  ],
  code: (subject: string, ip: string): ThrottleKey[] => [
    { policy: CODE_ACCOUNT, subject },
    { policy: CODE_NETWORK, subject: networkOf(ip) },
  ],
  confirmPassword: (userId: string): ThrottleKey => ({ policy: CONFIRM_USER, subject: userId }),
  refresh: (ip: string): ThrottleKey => ({ policy: REFRESH_NETWORK, subject: networkOf(ip) }),
};
