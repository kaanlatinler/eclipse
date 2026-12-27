import type { ReactNode } from 'react';
import { TextLink } from '@/components/action';
import { PageTitle } from '@/components/page-title';
import { links, site } from '@/config/site';
import { contentOf, type Locale, pathTo } from '@/content';

function Place({ name, text, children }: { name: string; text: string; children: ReactNode }) {
  return (
    <li className="border-umbra/30 grid gap-x-10 gap-y-2 border-t py-7 md:grid-cols-[minmax(0,4fr)_minmax(0,5fr)_minmax(0,3fr)]">
      <h3 className="text-heading">{name}</h3>
      <p className="text-lg leading-normal">{text}</p>
      <p className="text-lg md:text-right">{children}</p>
    </li>
  );
}

export function CommunityPage({ locale }: { locale: Locale }) {
  const { common, community: t } = contentOf(locale);
  const { server, issues, code, email } = t.places;
  return (
    <>
      <PageTitle title={t.title} text={t.text} />
      <section className="bg-violet text-umbra limb pt-[clamp(5rem,12vw,12rem)] pb-16 [&_:focus-visible]:outline-umbra lg:pb-24">
        <div className="wrap">
          <h2 className="text-title mb-10">{t.places.title}</h2>
          <ul>
            <Place name={server.name} text={server.text}>
              {site.communityInvite ? (
                <TextLink href={site.communityInvite} tone="dark">
                  {server.action}
                </TextLink>
              ) : (
                server.missing
              )}
            </Place>
            <Place name={issues.name} text={issues.text}>
              <TextLink href={links.issues} outside={common.newTab} tone="dark">
                {issues.action}
              </TextLink>
            </Place>
            <Place name={code.name} text={code.text}>
              <TextLink href={site.repository} outside={common.newTab} tone="dark">
                {code.action}
              </TextLink>
            </Place>
            {site.supportEmail && (
              <Place name={email.name} text={email.text}>
                <TextLink href={`mailto:${site.supportEmail}`} tone="dark">
                  {site.supportEmail}
                </TextLink>
              </Place>
            )}
          </ul>
          <p className="border-umbra/30 border-t pt-7">{t.places.note}</p>
        </div>
      </section>
      <section id="guidelines" className="wrap pt-24 lg:pt-36">
        <div className="grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <h2 className="text-title max-w-[10ch]">{t.guidelines.title}</h2>
            <p className="text-muted mt-6 max-w-[26rem] text-lg leading-normal">
              {t.guidelines.text}
            </p>
          </div>
          <div>
            <ul className="space-y-10">
              {t.guidelines.items.map(({ name, text }) => (
                <li key={name}>
                  <h3 className="text-heading">{name}</h3>
                  <p className="text-muted mt-2 max-w-[38rem] text-lg leading-normal">{text}</p>
                </li>
              ))}
            </ul>
            <p className="border-violet mt-12 max-w-[38rem] border-l-2 pl-5 text-lg">
              {t.guidelines.report}
            </p>
          </div>
        </div>
      </section>
      <section className="wrap pt-24 pb-24 lg:pt-36 lg:pb-36">
        <div className="border-line border-t pt-10">
          <h2 className="text-heading">{t.help.title}</h2>
          <p className="text-muted mt-2 text-lg">{t.help.text}</p>
          <p className="mt-4 text-lg">
            <TextLink href={pathTo(locale, 'support')}>{t.help.action}</TextLink>
          </p>
        </div>
      </section>
    </>
  );
}
