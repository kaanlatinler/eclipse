import { metadataOf } from '@/lib/metadata';
import { AboutPage } from '@/views/about';

export const metadata = metadataOf('en', 'about');

export default function Page() {
  return <AboutPage locale="en" />;
}
