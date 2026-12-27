import type { MetadataRoute } from 'next';
import { isDraft, LEGAL_PAGES } from '@/config/legal';
import { site } from '@/config/site';
import { LOCALES, type PageName, PATHS, pathTo } from '@/content';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  const { url } = site;
  if (!url) return [];
  const pages = (Object.keys(PATHS) as PageName[]).filter(
    (page) => !isDraft() || !LEGAL_PAGES.includes(page),
  );
  return LOCALES.flatMap((locale) =>
    pages.map((page) => ({ url: new URL(pathTo(locale, page), url).href })),
  );
}
