import { TextLink } from '@/components/action';
import { PageTitle } from '@/components/page-title';
import { isPublic, releases } from '@/config/releases';
import { contentOf, type Locale, pathTo } from '@/content';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';

const KINDS = ['breaking', 'added', 'improved', 'fixed'] as const;

export function ChangelogPage({ locale }: { locale: Locale }) {
  const { changelogPage: t, changelog } = contentOf(locale);
  return (
    <>
      <PageTitle title={t.title} text={t.text} />
      <ol className="wrap pb-24 lg:pb-36">
        {releases.map((release) => {
          const { version, channel, date } = release;
          const changes = changelog[version];
          return (
            <li
              key={version}
              id={`v${version}`}
              className="border-line grid gap-x-16 gap-y-8 border-t py-12 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:py-16"
            >
              <div className="lg:sticky lg:top-28 lg:self-start">
                <h2 className="text-title tabular-nums">{version}</h2>
                <p className="text-muted mt-2 text-lg">
                  {date ? <time dateTime={date}>{formatDate(date, locale)}</time> : t.unreleased}
                  {channel === 'beta' && `, ${t.channels.beta}`}
                </p>
                {isPublic(release) && (
                  <p className="mt-3">
                    <TextLink href={pathTo(locale, 'download')}>{t.download}</TextLink>
                  </p>
                )}
              </div>
              {changes && (
                <div>
                  <p className="text-lead">{changes.summary}</p>
                  {KINDS.map((kind) => {
                    const items = changes[kind];
                    return (
                      items && (
                        <div key={kind} className="mt-10">
                          <h3 className={cn('text-heading', kind === 'breaking' && 'text-flare')}>
                            {t.kinds[kind]}
                          </h3>
                          <ul className="marker:text-violet mt-4 list-disc space-y-2 pl-5 text-lg leading-normal">
                            {items.map((item) => (
                              <li key={item} className="pl-1.5">
                                {item}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )
                    );
                  })}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}
