import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { Action, TextLink } from '@/components/action';
import { Keys } from '@/components/keys';
import { PageTitle } from '@/components/page-title';
import { Shot } from '@/components/shot';
import { links } from '@/config/site';
import { contentOf, type Locale, pathTo } from '@/content';
import { cn } from '@/lib/cn';

const SECTIONS = [
  'community',
  'messages',
  'voice',
  'video',
  'screen',
  'people',
  'direct',
  'security',
  'desktop',
] as const;

function Heading({ title, text, className }: { title: string; text: string; className?: string }) {
  return (
    <div className={className}>
      <h2 className="text-title max-w-[15ch]">{title}</h2>
      <p className="text-lead text-muted mt-6 max-w-[38rem]">{text}</p>
    </div>
  );
}

function Notes({
  items,
  className,
}: {
  items: { name: string; text: string }[];
  className?: string;
}) {
  return (
    <dl className={cn('grid gap-x-10 gap-y-7', className)}>
      {items.map(({ name, text }) => (
        <div key={name}>
          <dt className="text-lg font-semibold">{name}</dt>
          <dd className="text-muted mt-1">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

function Part({
  id,
  className,
  children,
}: {
  id: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className={cn('pt-28 lg:pt-44', className)}>
      {children}
    </section>
  );
}

export function FeaturesPage({ locale }: { locale: Locale }) {
  const { common, features: t } = contentOf(locale);
  const { community, messages, voice, video, screen, people, direct, security, desktop } = t;
  return (
    <>
      <PageTitle title={t.title} text={t.text}>
        <nav aria-label={t.jump} className="mt-10">
          <ul className="flex flex-wrap gap-x-7 gap-y-1">
            {SECTIONS.map((id) => (
              <li key={id}>
                <TextLink href={`#${id}`} className="inline-block py-1.5 font-medium">
                  {t[id].name}
                </TextLink>
              </li>
            ))}
          </ul>
        </nav>
      </PageTitle>

      <section id="community" className="wrap pt-8">
        <div className="grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
          <Shot
            name="channels-tall"
            alt={community.channelsAlt}
            sizes="(width < 64rem) 60vw, 26rem"
            className="max-w-72 lg:max-w-none"
          />
          <div className="flex flex-col justify-between gap-12">
            <Heading title={community.title} text={community.text} />
            <div className="grid items-end gap-10 xl:grid-cols-[minmax(0,3fr)_minmax(0,4fr)]">
              <Notes items={community.notes} />
              <Shot
                name="invitations"
                alt={community.invitationsAlt}
                sizes="(width < 64rem) 92vw, 30rem"
              />
            </div>
          </div>
        </div>
      </section>

      <Part id="messages">
        <div className="wrap">
          <Heading title={messages.title} text={messages.text} className="lg:ml-[33%]" />
          <div className="emerge mt-14">
            <Shot
              name="search"
              small="channel-detail"
              alt={messages.alt}
              sizes="(width < 90rem) 92vw, 84rem"
            />
          </div>
          <ul className="mt-10 gap-x-10 sm:columns-2 lg:columns-3">
            {messages.list.map((item) => (
              <li key={item} className="flex gap-3 py-1.5 text-lg">
                <Check aria-hidden size={20} className="text-violet mt-1 shrink-0" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </Part>

      <Part id="voice">
        <div className="bg-umbra">
          <div className="wrap grid items-center gap-x-20 gap-y-14 py-20 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:py-32">
            <div>
              <Heading title={voice.title} text={voice.text} />
              <Notes items={voice.notes} className="mt-12 sm:grid-cols-2" />
            </div>
            <Shot name="voice" alt={voice.alt} sizes="(width < 64rem) 92vw, 36rem" bare />
          </div>
        </div>
      </Part>

      <Part id="video" className="overflow-clip">
        <div className="wrap grid items-end gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <Heading title={video.title} text={video.text} className="lg:pb-10" />
          <div className="lg:-mr-[max(12rem,calc((100vw-84rem)/2+6rem))]">
            <Shot name="speaker-detail" alt={video.alt} sizes="(width < 64rem) 92vw, 64rem" />
          </div>
        </div>
      </Part>

      <Part id="screen" className="overflow-clip">
        <div className="wrap grid items-center gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <div className="max-lg:order-last lg:-ml-[max(12rem,calc((100vw-84rem)/2+6rem))]">
            <Shot name="stage-detail" alt={screen.alt} sizes="(width < 64rem) 92vw, 64rem" />
          </div>
          <Heading title={screen.title} text={screen.text} />
        </div>
      </Part>

      <Part id="people">
        <div className="wrap grid gap-x-20 gap-y-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div className="self-center">
            <Heading title={people.title} text={people.text} />
            <p className="border-violet mt-8 max-w-[34rem] border-l-2 pl-5 text-lg">
              {people.block}
            </p>
          </div>
          <Shot name="friends-detail" alt={people.alt} sizes="(width < 64rem) 92vw, 44rem" />
        </div>
      </Part>

      <Part id="direct">
        <div className="wrap grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,8fr)_minmax(0,5fr)]">
          <div className="relative max-lg:order-last">
            <Shot name="group" alt={direct.groupAlt} sizes="(width < 64rem) 92vw, 48rem" />
            <div className="emerge absolute -top-8 right-4 w-[min(46%,20rem)] lg:-right-10">
              <Shot name="ringing" alt={direct.ringAlt} sizes="20rem" />
            </div>
          </div>
          <Heading title={direct.title} text={direct.text} className="self-end" />
        </div>
      </Part>

      <Part id="security">
        <div className="wrap">
          <Heading title={security.title} text={security.text} />
          <dl className="border-line mt-14 border-t">
            {security.facts.map(({ name, text }) => (
              <div
                key={name}
                className="border-line grid gap-x-16 gap-y-1 border-b py-5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"
              >
                <dt className="text-heading">{name}</dt>
                <dd className="text-muted max-w-[44rem] text-lg leading-normal">{text}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-6 text-lg">
            <TextLink href={links.security} outside={common.newTab}>
              {security.more}
            </TextLink>
          </p>
          <div className="mt-14 grid items-start gap-8 md:grid-cols-2">
            <Shot name="reports" alt={security.reportsAlt} sizes="(width < 48rem) 92vw, 42rem" />
            <Shot
              name="log"
              alt={security.logAlt}
              sizes="(width < 48rem) 92vw, 42rem"
              className="md:mt-16"
            />
          </div>
        </div>
      </Part>

      <Part id="desktop" className="pb-24 lg:pb-36">
        <div className="wrap grid gap-x-20 gap-y-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div>
            <Heading title={desktop.title} text={desktop.text} />
            <dl className="mt-10 space-y-3">
              {desktop.shortcuts.map(({ keys, does }) => (
                <div key={does} className="flex items-center justify-between gap-6">
                  <dt className="text-lg">{does}</dt>
                  <dd>
                    <Keys keys={keys} />
                  </dd>
                </div>
              ))}
            </dl>
            <p className="text-muted mt-6">{desktop.mac}</p>
          </div>
          <div>
            <Shot name="switcher" alt={desktop.switcherAlt} sizes="(width < 64rem) 92vw, 42rem" />
          </div>
          <ul className="lg:col-span-2 sm:columns-2 lg:columns-3">
            {desktop.list.map((item) => (
              <li key={item} className="flex gap-3 py-1.5 text-lg">
                <Check aria-hidden size={20} className="text-violet mt-1 shrink-0" />
                {item}
              </li>
            ))}
          </ul>
          <div className="lg:col-span-2">
            <Action href={pathTo(locale, 'download')}>{common.download}</Action>
          </div>
        </div>
      </Part>
    </>
  );
}
