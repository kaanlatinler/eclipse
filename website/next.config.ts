import type { NextConfig } from 'next';
import { WIDTHS } from './src/lib/widths';

export default {
  // Plain files for any web server. Nothing here needs a running Node.js.
  output: 'export',
  images: {
    loader: 'custom',
    loaderFile: './src/lib/image-loader.ts',
    deviceSizes: [...WIDTHS, 2880],
    imageSizes: [],
  },
  // The languages have a root layout each, so the page for a wrong address stands on its own.
  experimental: { globalNotFound: true },
} satisfies NextConfig;
