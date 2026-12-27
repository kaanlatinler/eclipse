import { TextLink } from '@/components/action';
import { FaqSearch } from '@/components/faq-search';
import { PageTitle } from '@/components/page-title';
import { StructuredData } from '@/components/structured-data';
import { contentOf, type Locale, pathTo } from '@/content';

export function FaqPage({ locale }: { locale: Locale }) {
  const { faq: t } = contentOf(locale);
  const questions = t.categories.flatMap(({ items }) => items);
  return (
    <>
      <StructuredData
        data={[
          {
            '@type': 'FAQPage',
            mainEntity: questions.map(({ q, a }) => ({
              '@type': 'Question',
              name: q,
              acceptedAnswer: { '@type': 'Answer', text: a },
            })),
          },
        ]}
      />
      <PageTitle title={t.title} />
      <div className="wrap pb-24 lg:pb-36">
        <FaqSearch
          categories={t.categories}
          labels={{
            search: t.search,
            clear: t.clear,
            none: t.none('{query}'),
            // A function cannot go to the browser, so all of its answers do.
            results: Object.fromEntries(
              questions.map((_, index) => [index + 1, t.count(index + 1)]),
            ),
          }}
          help={<TextLink href={pathTo(locale, 'support')}>{t.noneHelp}</TextLink>}
        />
      </div>
    </>
  );
}
