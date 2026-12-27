import Link from 'next/link';
import { contentOf, type Locale, pathTo } from '@/content';
import { site } from '@/config/site';
import { Mark } from './mark';
import { MobileMenu } from './mobile-menu';
import { NavLink } from './nav-link';

export function Logo({ locale }: { locale: Locale }) {
  return (
    <Link
      href={pathTo(locale, 'home')}
      aria-label={contentOf(locale).common.home}
      className="flex items-center gap-2.5 text-[1.375rem] leading-none font-[680] tracking-[-0.035em]"
    >
      <Mark className="size-7" />
      {site.name}
    </Link>
  );
}

export function Header({ locale }: { locale: Locale }) {
  const { common } = contentOf(locale);
  const { nav } = common;
  const main = (['features', 'community', 'support'] as const).map((page) => ({
    href: pathTo(locale, page),
    name: nav[page],
  }));
  const more = (['about', 'faq', 'changelog'] as const).map((page) => ({
    href: pathTo(locale, page),
    name: nav[page],
  }));
  const download = { href: pathTo(locale, 'download'), name: nav.download };
  return (
    <header className="bg-void settle sticky top-0 z-40 border-b">
      <div className="wrap flex h-18 items-center gap-10">
        <Logo locale={locale} />
        <nav aria-label={common.mainNavigation} className="hidden gap-7 md:flex">
          {main.map(({ href, name }) => (
            <NavLink key={href} href={href}>
              {name}
            </NavLink>
          ))}
        </nav>
        <Link
          href={download.href}
          className="bg-violet text-umbra hover:bg-violet-bright ml-auto rounded-[0.625rem] px-4 py-2 leading-6 font-semibold transition-colors"
        >
          {download.name}
        </Link>
        <MobileMenu
          links={[...main, download, ...more]}
          labels={{ open: common.openMenu, close: common.closeMenu, menu: common.menu }}
        />
      </div>
    </header>
  );
}
