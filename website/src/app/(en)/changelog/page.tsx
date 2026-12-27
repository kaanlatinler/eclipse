import { metadataOf } from '@/lib/metadata';
import { ChangelogPage } from '@/views/changelog';

export const metadata = metadataOf('en', 'changelog');

export default function Page() {
  return <ChangelogPage locale="en" />;
}
