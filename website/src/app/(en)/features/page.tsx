import { metadataOf } from '@/lib/metadata';
import { FeaturesPage } from '@/views/features';

export const metadata = metadataOf('en', 'features');

export default function Page() {
  return <FeaturesPage locale="en" />;
}
