import type { ReactNode } from 'react';
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import { Button } from './button.js';

interface PagesProps<Item> {
  query: UseInfiniteQueryResult<InfiniteData<{ items: Item[] }>>;
  /** What is loading, as in "Loading reports". */
  what: string;
  /** The name of the list, for screen readers. */
  label: string;
  /** Said when there is nothing. */
  empty: string;
  className?: string;
  children: (item: Item) => ReactNode;
}

/** A list that comes in pages, with everything that can happen on the way. */
export function Pages<Item>({ query, what, label, empty, className, children }: PagesProps<Item>) {
  const { data, error, isPending, isFetching, hasNextPage } = query;
  const items = data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      {isPending && <p className="text-muted">Loading {what}.</p>}
      {error && (
        <div className="mb-4 space-y-3">
          <p role="alert">{error.message}</p>
          <Button variant="quiet" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      )}
      {data && items.length === 0 && <p className="text-muted">{empty}</p>}
      {items.length > 0 && (
        <ul aria-label={label} className={className}>
          {items.map(children)}
        </ul>
      )}
      {hasNextPage && (
        <Button
          variant="quiet"
          className="mt-4"
          disabled={isFetching}
          onClick={() => void query.fetchNextPage()}
        >
          Show more
        </Button>
      )}
    </>
  );
}
