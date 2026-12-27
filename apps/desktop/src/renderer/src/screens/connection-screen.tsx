import type { ReactNode } from 'react';
import { Button } from '../components/button.js';
import { EclipseMark, type Phase } from '../components/eclipse-mark.js';

interface ConnectionScreenProps {
  host: string;
  version: string;
  failed: boolean;
  onRetry: () => void;
}

/** Shown until the server has answered once. */
export function ConnectionScreen({ host, version, failed, onRetry }: ConnectionScreenProps) {
  return failed ? (
    <Layout phase="apart" title="Can’t reach Eclipse" version={version}>
      <p>
        {host} isn’t answering. Check your internet connection. Eclipse keeps trying every few
        seconds.
      </p>
      <Button className="mt-6" onClick={onRetry}>
        Try again
      </Button>
    </Layout>
  ) : (
    <Layout phase="approaching" title="Connecting" version={version}>
      <p>Reaching {host}.</p>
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
        <EclipseMark phase={phase} className="h-30 w-50" />
        <div className="w-88">
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <div className="text-muted mt-2 text-base leading-relaxed">{children}</div>
        </div>
      </section>
      <footer className="text-muted self-end pb-6 text-xs">Version {version}</footer>
    </main>
  );
}
