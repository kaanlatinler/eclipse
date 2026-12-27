import { contentOf, type Locale } from '@/content';
import { latest, PLATFORMS } from '@/config/releases';
import { Action } from './action';

/** One line per system: a download where there is one, and otherwise the plain truth. */
export function PlatformList({ locale }: { locale: Locale }) {
  const { common, download } = contentOf(locale);
  const release = latest();
  return (
    <ul className="border-umbra/30 border-t">
      {PLATFORMS.map((platform) => {
        const files = release?.files.filter((file) => file.platform === platform) ?? [];
        return (
          <li
            key={platform}
            className="border-umbra/30 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b py-4"
          >
            <span className="text-heading">{common.platforms[platform]}</span>
            {files.length > 0 ? (
              <span className="flex flex-wrap gap-2">
                {files.map(({ url, format, architecture }) => (
                  <Action key={url} href={url} look="dark" className="min-h-11 px-4 text-base">
                    {download.formatNames[format]}
                    {files.some((other) => other.format === format && other.url !== url) &&
                      `, ${download.processors[platform][architecture]}`}
                  </Action>
                ))}
              </span>
            ) : (
              <span className="font-medium">{common.notYet}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
