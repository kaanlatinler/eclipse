import { changelog } from './changelog';
import { common } from './common';
import { faq } from './faq';
import { features } from './features';
import { home } from './home';
import { legalPage, privacy, terms } from './legal';
import { about, changelogPage, community, download, support } from './pages';

export const en = {
  common,
  home,
  features,
  download,
  about,
  community,
  faq,
  support,
  changelogPage,
  changelog,
  legalPage,
  privacy,
  terms,
};
/** What every language has to bring. */
export type Content = typeof en;
