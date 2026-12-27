import { Fragment } from 'react';
import { TextLink } from '@/components/action';
import { PageTitle } from '@/components/page-title';
import { isDraft, legal, type LegalGap } from '@/config/legal';
import { contentOf, type Locale } from '@/content';
import { formatDate } from '@/lib/format';

/** A text with the details of the operator in it. One that is unknown is marked, not hidden. */
function Filled({ text, locale }: { text: string; locale: Locale }) {
  const { gaps, toConfirm } = contentOf(locale).legalPage;
  return text.split(/\{(\w+)\}/).map((part, index) => {
    if (index % 2 === 0) return <Fragment key={index}>{part}</Fragment>;
    const gap = part as LegalGap;
    const value = legal[gap];
    if (value === null) {
      return (
        <mark key={index} className="bg-corona/15 text-corona rounded px-1.5 py-0.5">
          [{toConfirm}: {gaps[gap]}]
        </mark>
      );
    }
    if (gap === 'privacyEmail') {
      return (
        <TextLink key={index} href={`mailto:${value}`}>
          {value}
        </TextLink>
      );
    }
    return (
      <Fragment key={index}>{gap === 'effectiveDate' ? formatDate(value, locale) : value}</Fragment>
    );
  });
}

export function LegalPage({ locale, page }: { locale: Locale; page: 'privacy' | 'terms' }) {
  const content = contentOf(locale);
  const { title, intro, sections } = content[page];
  const { legalPage: t } = content;
  // Only the gaps of this page.
  const used = new Set(
    sections
      .flatMap(({ text, list = [] }) => [...text, ...list])
      .flatMap((text) => [...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name as LegalGap)),
  );
  const missing = [...used].filter((name) => legal[name] === null).length;
  return (
    <>
      <PageTitle title={title} text={intro}>
        {isDraft() ? (
          <div role="note" className="border-corona mt-10 max-w-[46rem] border-l-2 pl-5">
            <p className="text-corona text-lg font-semibold">{t.draft}</p>
            <p className="mt-1">{t.draftText(missing)}</p>
          </div>
        ) : (
          legal.effectiveDate && (
            <p className="text-muted mt-6">
              {t.effective(formatDate(legal.effectiveDate, locale))}
            </p>
          )
        )}
      </PageTitle>
      <div className="wrap grid gap-x-16 pb-24 lg:grid-cols-[16rem_minmax(0,1fr)] lg:pb-36">
        <nav aria-label={t.contents} className="hidden lg:sticky lg:top-28 lg:block lg:self-start">
          <ul className="space-y-1">
            {sections.map(({ id, title: name }) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  className="text-muted hover:text-moonlight inline-block py-1 transition-colors"
                >
                  {name}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="max-w-[44rem] space-y-14">
          {sections.map(({ id, title: name, text, list }) => (
            <section key={id} id={id}>
              <h2 className="text-heading">{name}</h2>
              <div className="mt-4 space-y-4 text-lg leading-relaxed">
                {text.map((paragraph) => (
                  <p key={paragraph}>
                    <Filled text={paragraph} locale={locale} />
                  </p>
                ))}
                {list && (
                  <ul className="marker:text-violet list-disc space-y-2 pl-5">
                    {list.map((item) => (
                      <li key={item} className="pl-1.5">
                        <Filled text={item} locale={locale} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
