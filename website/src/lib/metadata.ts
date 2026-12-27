import type { Metadata } from 'next';
import { isDraft, LEGAL_PAGES } from '@/config/legal';
import { site } from '@/config/site';
import { contentOf, LOCALES, type Locale, type PageName, pathTo } from '@/content';

/** Title, description, address and preview of a page. */
export function metadataOf(locale: Locale, page: PageName): Metadata {
  const t = contentOf(locale);
  const { title, description } = {
    home: t.home.meta,
    features: t.features.meta,
    download: t.download.meta,
    about: t.about.meta,
    community: t.community.meta,
    faq: t.faq.meta,
    support: t.support.meta,
    changelog: t.changelogPage.meta,
    privacy: t.privacy.meta,
    terms: t.terms.meta,
  }[page];
  const path = pathTo(locale, page);
  const full = page === 'home' ? title : `${title} | ${site.name}`;
  return {
    title: { absolute: full },
    description,
    ...(LEGAL_PAGES.includes(page) && isDraft() && { robots: { index: false, follow: true } }),
    alternates: site.url
      ? {
          canonical: path,
          ...(LOCALES.length > 1 && {
            languages: Object.fromEntries(LOCALES.map((each) => [each, pathTo(each, page)])),
          }),
        }
      : null,
    openGraph: {
      type: 'website',
      siteName: site.name,
      title: full,
      description,
      locale,
      ...(site.url && { url: path }),
      images: [{ url: '/og.png', width: 1200, height: 630, alt: t.home.hero.title }],
    },
    twitter: { card: 'summary_large_image', title: full, description, images: ['/og.png'] },
  };
}

export const sharedMetadata: Metadata = {
  metadataBase: new URL(site.url ?? 'http://localhost:3000'),
  applicationName: site.name,
  // Nobody should find a copy that does not know its own address.
  robots: site.url ? { index: true, follow: true } : { index: false, follow: false },
};
