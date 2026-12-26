import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AppInfo } from '../../../shared/ipc.js';
import { Button } from '../components/button.js';
import { EclipseMark, type Phase } from '../components/eclipse-mark.js';
import { fetchMeta } from '../lib/api.js';

const RETRY_MS = 5_000;

export function ConnectionScreen({ info }: { info: AppInfo }) {
  const meta = useQuery({
    queryKey: ['meta', info.apiUrl],
    queryFn: ({ signal }) => fetchMeta(info.apiUrl, signal),
    refetchInterval: RETRY_MS,
  });
  const host = new URL(info.apiUrl).host;

  if (meta.isError) {
    return (
      <Layout phase="apart" title="Can’t reach Eclipse" version={info.version}>
        <p>
          {host} isn’t answering. Check your internet connection. Eclipse keeps trying every few
          seconds.
        </p>
        <Button
          className="mt-6"
          onClick={() => {
            void meta.refetch();
          }}
        >
          Try again
        </Button>
      </Layout>
    );
  }
  if (meta.isPending) {
    return (
      <Layout phase="approaching" title="Connecting" version={info.version}>
        <p>Reaching {host}.</p>
      </Layout>
    );
  }
  return (
    <Layout phase="total" title="Connected" version={info.version}>
      <p>
        {host} is running Eclipse {meta.data.version}. This build has no sign-in yet.
      </p>
    </Layout>
  );
}

interface LayoutProps {
  phase: Phase;
  title: string;
  version: string;
  children: ReactNode;
}

function Layout({ phase, title, version, children }: LayoutProps) {
  return (
    <main className="grid h-screen grid-rows-[1fr_auto_1.2fr] px-10">
      <div />
      <section className="flex items-center justify-center gap-4" role="status">
        <EclipseMark phase={phase} />
        <div className="w-88">
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <div className="text-muted mt-2 text-base leading-relaxed">{children}</div>
        </div>
      </section>
      <footer className="text-muted self-end pb-6 text-xs">Version {version}</footer>
    </main>
  );
}
