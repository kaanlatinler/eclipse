'use client';

import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from 'react';
import { AnimatePresence, m } from 'framer-motion';
import { cn } from '@/lib/cn';
import { Motion } from '../motion';

interface Layout {
  name: string;
  text: string;
  picture: ReactNode;
}

/** The layouts of a call, to switch between as in the app. */
export function Layouts({ label, layouts }: { label: string; layouts: Layout[] }) {
  const [shown, setShown] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  const move = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (shown + step + layouts.length) % layouts.length;
    setShown(next);
    tabs.current[next]?.focus();
  };
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
        <div role="tablist" aria-label={label} className="bg-penumbra flex rounded-xl p-1">
          {layouts.map(({ name }, index) => (
            <button
              key={name}
              ref={(element) => {
                tabs.current[index] = element;
              }}
              type="button"
              role="tab"
              id={`${id}-tab-${index}`}
              aria-selected={index === shown}
              aria-controls={`${id}-panel`}
              tabIndex={index === shown ? 0 : -1}
              onClick={() => {
                setShown(index);
              }}
              onKeyDown={move}
              className={cn(
                'min-h-10 rounded-lg px-3.5 text-[0.9375rem] font-semibold transition-colors sm:px-5',
                index === shown ? 'bg-corona text-umbra' : 'text-muted hover:text-moonlight',
              )}
            >
              {name}
            </button>
          ))}
        </div>
        <p className="text-muted" aria-live="polite">
          {layouts[shown]?.text}
        </p>
      </div>
      <div
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-tab-${shown}`}
        className="grid"
      >
        <Motion>
          <AnimatePresence initial={false}>
            <m.div
              key={shown}
              className="col-start-1 row-start-1"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
            >
              {layouts[shown]?.picture}
            </m.div>
          </AnimatePresence>
        </Motion>
      </div>
    </div>
  );
}
