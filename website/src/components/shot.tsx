import { getImageProps } from 'next/image';
import { cn } from '@/lib/cn';
import { type ShotName, SHOTS } from '@/lib/shots';

const source = (name: ShotName) => {
  const { width, height } = SHOTS[name];
  return { src: `/shots/${name}@${width}`, width, height };
};

interface ShotProps {
  name: ShotName;
  alt: string;
  /** How wide it is on the page, as in the `sizes` of an image. */
  sizes: string;
  /** A detail that takes its place on phones, where the whole window would be too small to read. */
  small?: ShotName;
  /** Visible at once, so it must not wait. */
  first?: boolean;
  /** Without the frame around it. */
  bare?: boolean;
  className?: string;
}

/** A picture of the app. */
export function Shot({ name, alt, sizes, small, first = false, bare, className }: ShotProps) {
  const loading = first ? ('eager' as const) : ('lazy' as const);
  const { props } = getImageProps({
    ...source(name),
    alt,
    sizes,
    loading,
    ...(first && { fetchPriority: 'high' as const }),
  });
  const phone = small && getImageProps({ ...source(small), alt: '', sizes: '100vw' }).props;
  return (
    <picture>
      {phone && (
        <source
          media="(width < 40rem)"
          srcSet={phone.srcSet}
          sizes={phone.sizes}
          width={phone.width}
          height={phone.height}
        />
      )}
      <img
        {...props}
        alt={alt}
        className={cn('block h-auto w-full', !bare && 'pane bg-umbra', className)}
      />
    </picture>
  );
}
