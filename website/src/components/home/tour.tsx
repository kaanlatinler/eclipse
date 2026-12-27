'use client';

import { type ReactNode, useState } from 'react';
import { cn } from '@/lib/cn';

/** Where the areas are in the picture, in percent. */
const AREAS = [
  { left: 0, width: 5 },
  { left: 5, width: 16.67 },
  { left: 21.67, width: 61.63 },
  { left: 83.3, width: 16.7 },
];

/** A picture of the app, and its four areas. The shadow goes over whatever is not meant. */
export function Tour({
  areas,
  children,
}: {
  areas: { name: string; text: string }[];
  children: ReactNode;
}) {
  const [chosen, setChosen] = useState<number | null>(null);
  const [pointed, setPointed] = useState<number | null>(null);
  const shown = pointed ?? chosen;
  const [last, setLast] = useState(1);
  if (shown !== null && shown !== last) setLast(shown);
  const area = AREAS[last];
  return (
    <div className="mt-12 lg:mt-16">
      <div className="relative">
        {children}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-[clamp(0.5rem,1vw,0.9rem)]"
        >
          <div
            className={cn(
              'ease-orbit absolute inset-y-0 shadow-[0_0_0_200vw_rgb(14_13_18/0.84)] transition-[left,width,opacity] duration-500',
              shown === null && 'opacity-0',
            )}
            style={{ left: `${area?.left ?? 0}%`, width: `${area?.width ?? 0}%` }}
          />
        </div>
      </div>
      <ul className="mt-6 grid sm:grid-cols-2 sm:gap-x-8 lg:grid-cols-4">
        {areas.map(({ name, text }, index) => (
          <li key={name}>
            <button
              type="button"
              aria-pressed={chosen === index}
              onClick={() => {
                setChosen(chosen === index ? null : index);
              }}
              onPointerEnter={({ pointerType }) => {
                if (pointerType === 'mouse') setPointed(index);
              }}
              onPointerLeave={() => {
                setPointed(null);
              }}
              className={cn(
                'flex h-full w-full flex-col border-t-2 py-4 text-left transition-colors',
                shown === index ? 'border-violet' : 'border-line',
              )}
            >
              <span className="block text-lg font-semibold">{name}</span>
              <span className="text-muted mt-1 block">{text}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
