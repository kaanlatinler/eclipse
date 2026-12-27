import { type Content, en } from './en';

/**
 * The languages of the website. English is at the root. For another one, add its texts here and a
 * folder such as `app/(tr)/tr` with the same short pages as `app/(en)`. README.md has the steps.
 */
export type Locale = 'en';
export const LOCALES: readonly Locale[] = ['en'];

const contents: Record<Locale, Content> = { en };
export const contentOf = (locale: Locale): Content => contents[locale];

export const PATHS = {
  home: '/',
  features: '/features',
  download: '/download',
  about: '/about',
  community: '/community',
  faq: '/faq',
  support: '/support',
  changelog: '/changelog',
  privacy: '/privacy',
  terms: '/terms',
} as const;
export type PageName = keyof typeof PATHS;

const prefixes: Record<Locale, string> = { en: '' };
export const pathTo = (locale: Locale, page: PageName): string =>
  `${prefixes[locale]}${PATHS[page]}`.replace(/(.)\/$/, '$1');
