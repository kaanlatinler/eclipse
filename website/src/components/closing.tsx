import { contentOf, type Locale, pathTo } from '@/content';
import { Action } from './action';

/** The end of the home page: totality, a dark disc with a thin rim of gold. */
export function Closing({ locale }: { locale: Locale }) {
  const { common, home } = contentOf(locale);
  return (
    <section className="overflow-clip py-24 lg:py-36">
      <div className="wrap grid place-items-center">
        <div className="relative grid aspect-square w-[min(44rem,100%)] place-content-center justify-items-center text-center">
          <svg
            viewBox="0 0 200 200"
            aria-hidden="true"
            className="absolute inset-0 max-sm:-inset-x-[18%] max-sm:-inset-y-[18%]"
          >
            <circle cx="100" cy="100" r="99" className="fill-corona" />
            <circle cx="100.5" cy="99.5" r="97.4" className="fill-void" />
          </svg>
          <h2 className="text-title relative max-w-[11ch]">{home.final.title}</h2>
          <p className="text-muted text-lead relative mt-5 max-w-[22rem]">{home.final.text}</p>
          <Action href={pathTo(locale, 'download')} className="relative mt-8">
            {common.download}
          </Action>
        </div>
      </div>
    </section>
  );
}
