import { Action, TextLink } from '@/components/action';
import { PageTitle } from '@/components/page-title';
import { Plus } from 'lucide-react';
import { links, site } from '@/config/site';
import { contentOf, type Locale, pathTo } from '@/content';

export function SupportPage({ locale }: { locale: Locale }) {
  const { common, support: t } = contentOf(locale);
  return (
    <>
      <PageTitle title={t.title} text={t.text} />
      <div className="wrap grid gap-x-16 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label={t.topics} className="pb-12 lg:sticky lg:top-28 lg:self-start">
          <ul className="flex flex-wrap gap-x-6 gap-y-1 lg:block lg:space-y-1">
            {[
              ...t.guides,
              { id: 'bug', title: t.bug.title },
              { id: 'contact', title: t.contact.title },
            ].map(({ id, title }) => (
              <li key={id}>
                <TextLink href={`#${id}`} className="inline-block py-1.5 font-medium">
                  {title}
                </TextLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="space-y-20 lg:space-y-28">
          {t.guides.map(({ id, title, items }) => (
            <section key={id} id={id}>
              <h2 className="text-title">{title}</h2>
              <ul className="border-line mt-8 border-t">
                {items.map(({ problem, steps }) => (
                  <li key={problem} className="border-line border-b">
                    <details className="answer group">
                      <summary className="text-heading hover:text-violet-bright flex cursor-pointer list-none items-start justify-between gap-6 py-5 transition-colors">
                        {problem}
                        <Plus
                          aria-hidden
                          className="text-violet ease-orbit mt-1 shrink-0 transition-transform duration-300 group-open:rotate-45"
                        />
                      </summary>
                      {steps.length > 1 ? (
                        <ol className="marker:text-violet max-w-[42rem] list-decimal space-y-2.5 pb-7 pl-5 text-lg leading-normal marker:font-semibold">
                          {steps.map((step) => (
                            <li key={step} className="pl-1.5">
                              {step}
                            </li>
                          ))}
                        </ol>
                      ) : (
                        <p className="max-w-[42rem] pb-7 text-lg leading-normal">{steps[0]}</p>
                      )}
                    </details>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <section id="bug">
            <h2 className="text-title">{t.bug.title}</h2>
            <p className="text-lead text-muted mt-5 max-w-[42rem]">{t.bug.text}</p>
            <h3 className="mt-8 text-lg font-semibold">{t.bug.include}</h3>
            <ul className="marker:text-violet mt-3 max-w-[42rem] list-disc space-y-1.5 pl-5 text-lg leading-normal">
              {t.bug.items.map((item) => (
                <li key={item} className="pl-1.5">
                  {item}
                </li>
              ))}
            </ul>
            <div className="mt-8 flex flex-wrap gap-3">
              <Action href={links.newIssue} outside={common.newTab}>
                {t.bug.action}
              </Action>
              <Action href={links.issues} look="quiet" outside={common.newTab}>
                {t.bug.search}
              </Action>
            </div>
          </section>
          <section id="contact">
            <h2 className="text-title">{t.contact.title}</h2>
            {site.supportEmail ? (
              <>
                <p className="text-lead text-muted mt-5 max-w-[42rem]">{t.contact.email}</p>
                <p className="text-heading mt-4">
                  <TextLink href={`mailto:${site.supportEmail}`}>{site.supportEmail}</TextLink>
                </p>
              </>
            ) : (
              <p className="text-lead text-muted mt-5 max-w-[42rem]">{t.contact.missing}</p>
            )}
            <p className="border-violet mt-8 max-w-[42rem] border-l-2 pl-5 text-lg">
              {t.contact.abuse}
            </p>
          </section>
        </div>
      </div>
      <p className="wrap pt-20 pb-24 text-lg lg:pb-36">
        <TextLink href={pathTo(locale, 'faq')}>{t.faq}</TextLink>
      </p>
    </>
  );
}
