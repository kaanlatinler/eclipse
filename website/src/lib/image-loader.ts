import { WIDTHS } from './widths';

/**
 * The website is static files, so the sizes are made beforehand by capture/images.mjs. A source is
 * a name and its full width, such as `/shots/channel@2880`.
 */
export default function loader({ src, width }: { src: string; width: number }): string {
  const [name, full] = src.split('@');
  if (!full) return src;
  const size = WIDTHS.find((each) => each >= width && each < Number(full)) ?? Number(full);
  return `${name ?? ''}-${size}.webp`;
}
