import { Action, TextLink } from '@/components/action';
import { Mark } from '@/components/mark';
import { PageTitle } from '@/components/page-title';
import { latest, PLATFORMS, releases, requirements } from '@/config/releases';
import { links } from '@/config/site';
import { contentOf, type Locale, pathTo } from '@/content';
import { formatDate, formatSize } from '@/lib/format';

export function DownloadPage({ locale }: { locale: Locale }) {
  const { common, download: t } = contentOf(locale);
  const release = latest();
  const next = releases[0];
  return (
    <>
      <PageTitle
        title={t.title}
        {...(release?.date && {
          text: t.text(release.version, formatDate(release.date, locale)),
        })}
      />

      {!release && next && (
        <section className="wrap">
          <div className="bg-umbra grid items-center gap-x-12 gap-y-8 rounded-2xl p-7 sm:grid-cols-[auto_1fr] sm:p-10">
            <Mark moon="fill-umbra" className="size-24 sm:size-32" />
            <div>
              <h2 className="text-heading">{t.notYet.title}</h2>
              <p className="text-muted mt-2 max-w-[44rem] text-lg leading-normal">
                {t.notYet.text(next.version)}
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-x-7 gap-y-4">
                <Action href={links.releases} outside={common.newTab}>
                  {t.notYet.follow}
                </Action>
                <TextLink href={pathTo(locale, 'changelog')} className="text-lg">
                  {t.notYet.changes(next.version)}
                </TextLink>
              </div>
            </div>
          </div>
        </section>
      )}

      <section aria-label={t.platforms} className="wrap pt-14">
        <ul>
          {PLATFORMS.map((platform) => {
            const { system, architectures, formats } = requirements[platform];
            const files = release?.files.filter((file) => file.platform === platform) ?? [];
            const facts = [
              [t.requires, `${system} ${platform === 'linux' ? t.current : t.orLater}`],
              [t.processor, architectures.map((each) => t.processors[platform][each]).join(', ')],
              [
                t.formats,
                formats.map((each) => t.formatNames[each as keyof typeof t.formatNames]).join(', '),
              ],
            ];
            return (
              <li
                key={platform}
                id={platform}
                className="border-line grid gap-x-16 gap-y-7 border-t py-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,4fr)_minmax(0,4fr)]"
              >
                <h2 className="text-title">{common.platforms[platform]}</h2>
                <dl className="space-y-3">
                  {facts.map(([name, value]) => (
                    <div key={name}>
                      <dt className="text-muted text-sm">{name}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
                {files.length === 0 ? (
                  <p className="text-muted text-lg lg:text-right">{common.notYet}</p>
                ) : (
                  <ul className="space-y-6">
                    {files.map(({ url, format, architecture, bytes, sha256 }) => (
                      <li key={url}>
                        <Action href={url} className="w-full">
                          {common.getFor(
                            files.length > 1 && platform === 'macos'
                              ? t.processors.macos[architecture]
                              : common.platforms[platform],
                          )}
                          {platform === 'linux' && files.length > 1 && ` (.${format})`}
                        </Action>
                        <p className="text-muted mt-2 text-sm">
                          {t.formatNames[format]}, {formatSize(bytes, locale)}
                        </p>
                        <p className="text-muted mt-1 text-sm">
                          {t.checksum}: <code className="text-xs break-all">{sha256}</code>
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
        {release && (
          <p className="border-line border-t pt-6 text-lg">
            <TextLink href={`${pathTo(locale, 'changelog')}#v${release.version}`}>
              {t.notes}
            </TextLink>
            <span className="text-muted ml-6">{t.older}</span>
          </p>
        )}
      </section>

      <section className="wrap grid gap-x-16 gap-y-8 pt-24 lg:grid-cols-[1fr_2fr] lg:pt-36">
        <h2 className="text-title">{t.needs.title}</h2>
        <ul className="space-y-3 text-lg">
          {t.needs.items.map((item) => (
            <li key={item} className="border-line border-b pb-3">
              {item}
            </li>
          ))}
        </ul>
      </section>

      <section className="wrap pt-24 lg:pt-36">
        <h2 className="text-title">{t.install.title}</h2>
        <div className="mt-10 grid gap-12 md:grid-cols-3">
          {PLATFORMS.map((platform) => (
            <div key={platform}>
              <h3 className="text-heading">{common.platforms[platform]}</h3>
              <ol className="marker:text-violet mt-4 list-decimal space-y-3 pl-5 marker:font-semibold">
                {t.install[platform].map((step) => (
                  <li key={step} className="pl-1">
                    {step}
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </section>

      <section className="wrap grid gap-x-16 gap-y-8 pt-24 pb-24 lg:grid-cols-[1fr_2fr] lg:pt-36 lg:pb-36">
        <h2 className="text-title">{t.verify.title}</h2>
        <div>
          <p className="text-lead text-muted max-w-[42rem]">{t.verify.text}</p>
          <dl className="mt-8 space-y-4">
            {PLATFORMS.map((platform) => (
              <div key={platform} className="grid gap-x-6 gap-y-1 sm:grid-cols-[6rem_1fr]">
                <dt className="font-semibold">{common.platforms[platform]}</dt>
                <dd className="min-w-0">
                  <code className="bg-penumbra block overflow-x-auto rounded-md px-3 py-1.5 text-sm">
                    {t.verify.commands[platform]}
                  </code>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
    </>
  );
}
