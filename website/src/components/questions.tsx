import { Plus } from 'lucide-react';

export interface Question {
  id: string;
  q: string;
  a: string;
}

/** Questions that open. They are plain HTML, so they work before and without any script. */
export function Questions({ items }: { items: Question[] }) {
  return (
    <ul className="border-line border-t">
      {items.map(({ id, q, a }) => (
        <li key={id} className="border-line border-b">
          <details id={id} className="answer group">
            <summary className="hover:text-violet-bright flex cursor-pointer list-none items-start justify-between gap-6 py-5 text-lg leading-snug font-semibold transition-colors">
              {q}
              <Plus
                aria-hidden
                className="text-violet ease-orbit mt-0.5 shrink-0 transition-transform duration-300 group-open:rotate-45"
              />
            </summary>
            <p className="text-muted max-w-[42rem] pb-6 text-[1.0625rem]">{a}</p>
          </details>
        </li>
      ))}
    </ul>
  );
}
