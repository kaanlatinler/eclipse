import { metadataOf } from '@/lib/metadata';
import { HomePage } from '@/views/home';

export const metadata = metadataOf('en', 'home');

export default function Page() {
  return <HomePage locale="en" />;
}
