import { metadataOf } from '@/lib/metadata';
import { DownloadPage } from '@/views/download';

export const metadata = metadataOf('en', 'download');

export default function Page() {
  return <DownloadPage locale="en" />;
}
