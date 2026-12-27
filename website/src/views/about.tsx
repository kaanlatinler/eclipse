import { Mark } from '@/components/mark';
import { PageTitle } from '@/components/page-title';
import { contentOf, type Locale } from '@/content';

export function AboutPage({ locale }: { locale: Locale }) {
  const { about: t } = contentOf(locale);
  return (
    <>
      <PageTitle title={t.title} text={t.intro} />
      <section aria-label={t.phases.label} className="bg-umbra">
        <ol className="wrap grid gap-x-12 gap-y-12 py-16 sm:grid-cols-3 lg:py-24">
          {t.phases.items.map(({ phase, name, text }) => (
            <li key={phase} className="flex items-center gap-6 sm:block">
              <Mark
                phase={phase}
                moon="fill-umbra"
                className="w-28 shrink-0 sm:w-[min(100%,17rem)]"
              />
              <div>
                <h2 className="text-heading sm:mt-7">{name}</h2>
                <p className="text-muted mt-1.5 max-w-[19rem]">{text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <div className="wrap pt-24 pb-24 lg:pt-36 lg:pb-36">
        {t.sections.map(({ title, text }) => (
          <section
            key={title}
            className="border-line grid gap-x-16 gap-y-5 border-t py-12 lg:grid-cols-2 lg:py-16"
          >
            <h2 className="text-title">{title}</h2>
            <div className="text-lead max-w-[38rem] space-y-5">
              {text.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
