import { metadataOf } from '@/lib/metadata';
import { SupportPage } from '@/views/support';

export const metadata = metadataOf('en', 'support');

export default function Page() {
  return <SupportPage locale="en" />;
}
