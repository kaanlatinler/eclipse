import { contentOf, type Locale, type PageName, pathTo } from '@/content';
import { latest } from '@/config/releases';
import { site } from '@/config/site';
import Link from 'next/link';
import { Logo } from './header';

export function Footer({ locale }: { locale: Locale }) {
  const { common } = contentOf(locale);
  const { footer, nav } = common;
  const release = latest();
  const groups: { title: string; pages: (PageName & keyof typeof nav)[] }[] = [
    { title: footer.product, pages: ['features', 'download', 'changelog', 'about'] },
    { title: footer.help, pages: ['support', 'faq', 'community'] },
    { title: footer.legal, pages: ['privacy', 'terms'] },
  ];
  return (
    <footer className="border-line border-t">
      <div className="wrap grid gap-12 py-14 lg:grid-cols-[1fr_auto] lg:gap-24">
        <div className="max-w-sm">
          <Logo locale={locale} />
          <p className="text-muted mt-5">{footer.line}</p>
          <p className="text-muted mt-5 text-sm">
            {release ? footer.status(release.version) : footer.noStatus}
          </p>
        </div>
        <nav
          aria-label={common.footerNavigation}
          className="grid grid-cols-2 gap-x-14 gap-y-10 sm:grid-cols-4"
        >
          {groups.map(({ title, pages }) => (
            <div key={title}>
              <h2 className="font-semibold">{title}</h2>
              <ul className="mt-3 space-y-1">
                {pages.map((page) => (
                  <li key={page}>
                    <Link
                      href={pathTo(locale, page)}
                      className="text-muted hover:text-moonlight inline-block py-1 transition-colors"
                    >
                      {nav[page]}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div>
            <h2 className="font-semibold">{nav.community}</h2>
            <ul className="mt-3 space-y-1">
              {site.social.map(({ name, url }) => (
                <li key={url}>
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-muted hover:text-moonlight inline-block py-1 transition-colors"
                  >
                    {name}
                    <span className="sr-only"> {common.newTab}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </nav>
      </div>
    </footer>
  );
}
