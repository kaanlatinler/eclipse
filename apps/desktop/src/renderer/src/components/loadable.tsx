import type { ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Button } from './button.js';

interface LoadableProps<T> {
  query: UseQueryResult<T>;
  /** What is loading, as in "Loading members". */
  what: string;
  children: (data: T) => ReactNode;
}

/** The three states of anything that comes from the server. */
export function Loadable<T>({ query, what, children }: LoadableProps<T>) {
  if (query.data !== undefined) return children(query.data);
  if (query.isPending) return <p className="text-muted">Loading {what}.</p>;
  return (
    <div className="space-y-3">
      <p role="alert">{query.error?.message}</p>
      <Button variant="quiet" onClick={() => void query.refetch()}>
        Try again
      </Button>
    </div>
  );
}
