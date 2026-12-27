import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppWindow } from 'lucide-react';
import type { ScreenSource } from '../../../shared/ipc.js';
import { Dialog } from '../components/dialog.js';
import { Loadable } from '../components/loadable.js';
import { shareScreen } from './voice.js';

/** Lets the person pick what others will see. Nothing is recorded before that. */
export function ScreenPicker({ trigger }: { trigger: ReactNode }) {
  return (
    <Dialog
      trigger={trigger}
      title="Share a screen or window"
      description="Everybody here sees all of it, including notifications that appear on it."
    >
      {(close) => <Sources onDone={close} />}
    </Dialog>
  );
}

function Sources({ onDone }: { onDone: () => void }) {
  const sources = useQuery({
    queryKey: ['screens'],
    queryFn: () => window.eclipse.listScreens(),
    // Only the newest list can be chosen from.
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  return (
    <Loadable query={sources} what="your screens and windows">
      {(list) =>
        list.length === 0 ? (
          <p role="alert">
            Your computer doesn’t show Eclipse any screen. On macOS, allow screen recording for
            Eclipse in the privacy settings.
          </p>
        ) : (
          <div className="space-y-5">
            <Group
              title="Screens"
              sources={list.filter(({ kind }) => kind === 'SCREEN')}
              {...{ onDone }}
            />
            <Group
              title="Windows"
              sources={list.filter(({ kind }) => kind === 'WINDOW')}
              {...{ onDone }}
            />
          </div>
        )
      }
    </Loadable>
  );
}

function Group({
  title,
  sources,
  onDone,
}: {
  title: string;
  sources: ScreenSource[];
  onDone: () => void;
}) {
  if (sources.length === 0) return null;
  return (
    <section>
      <h3 className="mb-2 font-medium">{title}</h3>
      <ul aria-label={title} className="grid grid-cols-2 gap-3">
        {sources.map(({ id, name, thumbnail }) => (
          <li key={id} className="min-w-0">
            <button
              type="button"
              aria-label={`Share ${name}`}
              className="hover:border-violet border-line w-full overflow-hidden rounded-lg border text-left"
              onClick={() => {
                onDone();
                void shareScreen(id);
              }}
            >
              <span className="bg-umbra grid aspect-video place-items-center">
                {thumbnail ? (
                  <img src={thumbnail} alt="" className="size-full object-contain" />
                ) : (
                  <AppWindow className="text-muted" aria-hidden />
                )}
              </span>
              <span className="block truncate px-2.5 py-1.5">{name}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
