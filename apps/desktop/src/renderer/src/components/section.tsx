import type { ReactNode } from 'react';

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="border-line mt-10 grid grid-cols-[9rem_1fr] gap-6 border-t pt-8 first-of-type:mt-8"
    >
      <h2 className="text-base font-semibold">{title}</h2>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
