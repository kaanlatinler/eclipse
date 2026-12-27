import { metadataOf } from '@/lib/metadata';
import { FaqPage } from '@/views/faq';

export const metadata = metadataOf('en', 'faq');

export default function Page() {
  return <FaqPage locale="en" />;
}
