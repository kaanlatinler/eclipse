import type { ReactNode } from 'react';
import { contentOf, type Locale } from '@/content';
import { schibsted } from '@/lib/font';
import { Footer } from './footer';
import { Header } from './header';

/** What every page has around it. */
export function Document({ locale, children }: { locale: Locale; children: ReactNode }) {
  return (
    <html lang={locale} className={schibsted.variable} data-scroll-behavior="smooth">
      <body>
        <a
          href="#content"
          className="bg-violet text-umbra sr-only z-50 rounded-lg px-4 py-2 font-semibold focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          {contentOf(locale).common.skip}
        </a>
        <Header locale={locale} />
        <main id="content" tabIndex={-1} className="outline-none">
          {children}
        </main>
        <Footer locale={locale} />
      </body>
    </html>
  );
}
