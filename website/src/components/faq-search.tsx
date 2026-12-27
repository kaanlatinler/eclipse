'use client';

import { useDeferredValue, useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { type Question, Questions } from './questions';

interface FaqSearchProps {
  categories: { id: string; name: string; items: Question[] }[];
  labels: { search: string; clear: string; results: Record<number, string>; none: string };
  /** Shown under the search when it finds nothing. */
  help: ReactNode;
}

const plain = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** All questions by category, and a search that leaves those with every word in them. */
export function FaqSearch({ categories, labels, help }: FaqSearchProps) {
  const [query, setQuery] = useState('');
  const words = plain(useDeferredValue(query)).split(/\s+/).filter(Boolean);
  const found = categories
    .map((category) => ({
      ...category,
      items: category.items.filter(({ q, a }) => {
        const text = plain(`${category.name} ${q} ${a}`);
        return words.every((word) => text.includes(word));
      }),
    }))
    .filter(({ items }) => items.length > 0);
  const count = found.reduce((sum, { items }) => sum + items.length, 0);

  // A link to one question opens it.
  useEffect(() => {
    const open = () => {
      const target = document.getElementById(location.hash.slice(1));
      if (target instanceof HTMLDetailsElement) target.open = true;
    };
    open();
    window.addEventListener('hashchange', open);
    return () => {
      window.removeEventListener('hashchange', open);
    };
  }, []);

  return (
    <>
      <div role="search" className="relative">
        <Search aria-hidden className="text-muted absolute top-1/2 left-5 -translate-y-1/2" />
        <input
          type="text"
          enterKeyHint="search"
          autoComplete="off"
          aria-label={labels.search}
          placeholder={labels.search}
          value={query}
          onChange={({ target }) => {
            setQuery(target.value);
          }}
          className="bg-umbra ring-line placeholder:text-muted focus-visible:ring-violet h-16 w-full rounded-2xl pr-16 pl-14 text-lg ring-1 outline-none ring-inset focus-visible:ring-2"
        />
        {query && (
          <button
            type="button"
            aria-label={labels.clear}
            onClick={() => {
              setQuery('');
            }}
            className="text-muted hover:text-moonlight absolute top-1/2 right-3 grid size-11 -translate-y-1/2 place-items-center"
          >
            <X aria-hidden />
          </button>
        )}
      </div>
      <p role="status" className="text-muted mt-4 min-h-6">
        {words.length > 0 &&
          (count > 0 ? labels.results[count] : labels.none.replace('{query}', query.trim()))}
      </p>
      {count === 0 && <div className="mt-2 text-lg">{help}</div>}
      {found.map(({ id, name, items }) => (
        <section
          key={id}
          aria-labelledby={`${id}-title`}
          className="grid gap-x-16 gap-y-5 pt-14 lg:grid-cols-[1fr_2fr] lg:pt-20"
        >
          <h2 id={`${id}-title`} className="text-heading">
            {name}
          </h2>
          <Questions items={items} />
        </section>
      ))}
    </>
  );
}
