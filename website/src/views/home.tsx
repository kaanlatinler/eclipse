import { Headphones, Mic, MonitorUp, PhoneOff, Video } from 'lucide-react';
import { Action, TextLink } from '@/components/action';
import { Closing } from '@/components/closing';
import { FeatureIndex } from '@/components/home/feature-index';
import { HeroEclipse } from '@/components/home/hero-eclipse';
import { Layouts } from '@/components/home/layouts';
import { Tour } from '@/components/home/tour';
import { Keys } from '@/components/keys';
import { PlatformList } from '@/components/platforms';
import { Questions } from '@/components/questions';
import { Shot } from '@/components/shot';
import { StructuredData } from '@/components/structured-data';
import { latest } from '@/config/releases';
import { links, site } from '@/config/site';
import { contentOf, type Locale, pathTo } from '@/content';
import { cn } from '@/lib/cn';

const ICONS = {
  microphone: Mic,
  headphones: Headphones,
  camera: Video,
  screen: MonitorUp,
  leave: PhoneOff,
};

export function HomePage({ locale }: { locale: Locale }) {
  const { common, home, faq } = contentOf(locale);
  const release = latest();
  const questions = faq.categories
    .flatMap(({ items }) => items)
    .filter(({ id }) => home.faq.ids.includes(id));
  return (
    <>
      <StructuredData
        data={[
          {
            '@type': 'WebSite',
            name: site.name,
            description: home.meta.description,
            ...(site.url && { url: site.url }),
          },
          {
            '@type': 'SoftwareApplication',
            name: site.name,
            description: home.meta.description,
            applicationCategory: 'CommunicationApplication',
            ...(site.url && { url: site.url }),
            // Only what can really be had.
            ...(release && {
              softwareVersion: release.version,
              datePublished: release.date,
              operatingSystem: [
                ...new Set(release.files.map(({ platform }) => common.platforms[platform])),
              ].join(', '),
              ...(site.url && { downloadUrl: `${site.url}${pathTo(locale, 'download')}` }),
            }),
          },
        ]}
      />

      <section className="overflow-clip pt-10 lg:pt-16">
        <div className="wrap">
          <h1 className="text-display relative z-10 max-w-[10ch]">{home.hero.title}</h1>
          <div className="mt-8 grid gap-x-12 lg:mt-10 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,25rem)_minmax(0,1fr)]">
            <div className="relative z-10 max-w-lg">
              <p className="text-lead">{home.hero.text}</p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Action href={pathTo(locale, 'download')}>{common.download}</Action>
                <Action href={pathTo(locale, 'features')} look="quiet">
                  {common.explore}
                </Action>
              </div>
              <p className="text-muted mt-6 text-sm">{home.desktop.platforms}</p>
            </div>
            <div className="mt-52 sm:mt-72 lg:mt-2 lg:-mr-[max(12rem,calc((100vw-84rem)/2+6rem))]">
              <HeroEclipse>
                <Shot
                  name="grid"
                  small="grid-detail"
                  alt={home.hero.alt}
                  sizes="(width < 64rem) 92vw, 72rem"
                  first
                />
              </HeroEclipse>
            </div>
          </div>
        </div>
      </section>

      <section className="wrap pt-28 lg:pt-44">
        <div className="grid items-end gap-x-16 gap-y-5 lg:grid-cols-[1fr_22rem]">
          <h2 className="text-title max-w-[13ch]">{home.tour.title}</h2>
          <p className="text-muted text-lead">{home.tour.text}</p>
        </div>
        <Tour areas={home.tour.areas}>
          <Shot name="channel" alt={home.tour.alt} sizes="(width < 90rem) 92vw, 84rem" />
        </Tour>
      </section>

      <section className="wrap pt-28 lg:pt-44">
        <h2 className="text-title mb-10 lg:mb-14">{home.features.title}</h2>
        <FeatureIndex
          features={home.features.items.map(({ name, text, shot, alt }) => ({
            name,
            text,
            picture: <Shot name={shot} alt={alt} sizes="(width < 64rem) 92vw, 46rem" />,
          }))}
        />
        <p className="mt-8 text-lg">
          <TextLink href={pathTo(locale, 'features')}>{home.features.more}</TextLink>
        </p>
      </section>

      <section className="pt-28 lg:pt-44">
        <div className="wrap">
          <h2 className="text-display">{home.voice.title}</h2>
          <p className="text-lead text-muted mt-6 mb-14 max-w-[46rem] lg:mt-8 lg:mb-20 lg:ml-[33%]">
            {home.voice.text}
          </p>
          <Layouts
            label={home.voice.layoutsLabel}
            layouts={home.voice.layouts.map(({ name, text, shot, small, alt }) => ({
              name,
              text,
              picture: (
                <Shot name={shot} small={small} alt={alt} sizes="(width < 90rem) 92vw, 84rem" />
              ),
            }))}
          />
          <h3 className="sr-only">{home.voice.controlsTitle}</h3>
          <ul className="mt-10 grid gap-x-8 gap-y-6 sm:grid-cols-3 lg:grid-cols-5">
            {home.voice.controls.map(({ icon, name, text }) => {
              const Icon = ICONS[icon];
              return (
                <li key={icon} className="flex gap-4 lg:block">
                  <span
                    aria-hidden
                    className={cn(
                      'grid size-12 shrink-0 place-items-center rounded-xl',
                      icon === 'camera' ? 'bg-corona text-umbra' : 'bg-raised',
                      icon === 'leave' && 'text-flare bg-flare/15',
                    )}
                  >
                    <Icon size={21} />
                  </span>
                  <div className="lg:mt-4">
                    <h4 className="font-semibold">{name}</h4>
                    <p className="text-muted">{text}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="wrap grid items-center gap-x-20 gap-y-14 pt-28 lg:grid-cols-[minmax(0,6fr)_minmax(0,6fr)] lg:pt-44">
        <div>
          <h2 className="text-title max-w-[12ch]">{home.community.title}</h2>
          <p className="text-lead text-muted mt-6 max-w-[36rem]">{home.community.text}</p>
          <dl className="mt-10 grid gap-x-10 gap-y-7 sm:grid-cols-2">
            {home.community.points.map(({ name, text }) => (
              <div key={name}>
                <dt className="text-lg font-semibold">{name}</dt>
                <dd className="text-muted mt-1">{text}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="grid grid-cols-[7fr_5fr] items-end">
          <Shot name="role" alt={home.community.roleAlt} sizes="(width < 64rem) 55vw, 24rem" />
          <div className="emerge relative z-10 mb-[12%] -ml-[42%]">
            <Shot
              name="permissions"
              alt={home.community.channelAlt}
              sizes="(width < 64rem) 55vw, 24rem"
            />
          </div>
        </div>
      </section>

      <section className="wrap pt-28 pb-24 lg:pt-44 lg:pb-36">
        <div className="grid items-end gap-x-16 gap-y-10 lg:grid-cols-2">
          <div>
            <h2 className="text-title max-w-[10ch]">{home.desktop.title}</h2>
            <p className="text-lead text-muted mt-6 max-w-[34rem]">{home.desktop.text}</p>
          </div>
          <div>
            <Keys keys={home.desktop.keys} large />
            <p className="text-muted mt-5 max-w-[32rem]">{home.desktop.keysText}</p>
          </div>
        </div>
        <ul className="mt-14 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:mt-20 lg:grid-cols-4">
          {home.desktop.points.map(({ name, text }) => (
            <li key={name}>
              <h3 className="text-lg leading-snug font-semibold">{name}</h3>
              <p className="text-muted mt-1.5">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="bg-violet text-umbra limb overflow-clip pt-[clamp(6rem,13vw,13rem)] pb-20 lg:pb-28 [&_:focus-visible]:outline-umbra">
        <div className="wrap grid gap-x-20 gap-y-12 lg:grid-cols-2">
          <div>
            <h2 className="text-title max-w-[13ch]">
              {release ? home.download.title(release.version) : home.download.notYetTitle}
            </h2>
            <p className="text-lead mt-6 max-w-[34rem]">
              {release ? home.download.text : home.download.notYetText}
            </p>
          </div>
          <div className="self-end">
            <PlatformList locale={locale} />
            <div className="mt-8 flex flex-wrap gap-3">
              <Action href={pathTo(locale, 'download')} look="dark">
                {home.download.details}
              </Action>
              {!release && (
                <Action href={links.releases} look="outline" outside={common.newTab}>
                  {home.download.follow}
                </Action>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="wrap grid gap-x-16 gap-y-10 pt-24 lg:grid-cols-[1fr_2fr] lg:pt-36">
        <div>
          <h2 className="text-title">{home.faq.title}</h2>
          <p className="mt-6 text-lg">
            <TextLink href={pathTo(locale, 'faq')}>{home.faq.all}</TextLink>
          </p>
        </div>
        <Questions items={questions} />
      </section>

      <Closing locale={locale} />
    </>
  );
}
