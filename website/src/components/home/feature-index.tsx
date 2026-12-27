'use client';

import { type ReactNode, useId, useState } from 'react';
import { AnimatePresence, m } from 'framer-motion';
import { cn } from '@/lib/cn';
import { Motion } from '../motion';

interface Feature {
  name: string;
  text: string;
  picture: ReactNode;
}

/** All features by name. The chosen one says more, and shows itself next to the list. */
export function FeatureIndex({ features }: { features: Feature[] }) {
  const [open, setOpen] = useState(0);
  const id = useId();
  return (
    <div className="grid gap-x-16 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <ul className="border-line border-t">
        {features.map(({ name, text, picture }, index) => {
          const active = index === open;
          return (
            <li key={name} className="border-line border-b">
              <h3>
                <button
                  type="button"
                  aria-expanded={active}
                  aria-controls={`${id}-${index}`}
                  onClick={() => {
                    setOpen(index);
                  }}
                  className={cn(
                    'text-heading block w-full py-3 text-left transition-[color,padding] duration-300 lg:py-2.5',
                    active ? 'text-moonlight lg:pl-3' : 'text-muted hover:text-moonlight',
                  )}
                >
                  {name}
                </button>
              </h3>
              <div
                id={`${id}-${index}`}
                inert={!active}
                className={cn(
                  'ease-orbit grid transition-[grid-template-rows,opacity] duration-400',
                  active ? 'grid-rows-[1fr]' : 'grid-rows-[0fr] opacity-0',
                )}
              >
                <div className="overflow-hidden">
                  <p className="text-muted max-w-prose pb-4 text-lg leading-normal lg:pl-3">
                    {text}
                  </p>
                  {active && <div className="p-px pb-6 lg:hidden">{picture}</div>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="hidden lg:block">
        <div className="sticky top-28 aspect-4/3">
          <Motion>
            <AnimatePresence initial={false}>
              <m.div
                key={open}
                className="absolute inset-0"
                initial={{ opacity: 0, clipPath: 'inset(0 100% 0 0)' }}
                animate={{ opacity: 1, clipPath: 'inset(0 0% 0 0)' }}
                exit={{ opacity: 0 }}
              >
                {features[open]?.picture}
              </m.div>
            </AnimatePresence>
          </Motion>
        </div>
      </div>
    </div>
  );
}
