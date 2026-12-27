import { metadataOf } from '@/lib/metadata';
import { LegalPage } from '@/views/legal';

export const metadata = metadataOf('en', 'terms');

export default function Page() {
  return <LegalPage locale="en" page="terms" />;
}
