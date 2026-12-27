import { metadataOf } from '@/lib/metadata';
import { CommunityPage } from '@/views/community';

export const metadata = metadataOf('en', 'community');

export default function Page() {
  return <CommunityPage locale="en" />;
}
