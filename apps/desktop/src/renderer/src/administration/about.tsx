import { useQuery } from '@tanstack/react-query';
import { Button } from '../components/button.js';
import { adminUserQuery } from './queries.js';

/** Says that a page only shows what concerns one person, and how to see the rest. */
export function About({ userId, onClear }: { userId: string; onClear: () => void }) {
  const { data } = useQuery(adminUserQuery(userId));
  return (
    <p className="bg-raised mb-6 flex items-center justify-between gap-4 rounded-lg px-4 py-2.5">
      <span className="truncate">Only about {data ? `${data.name} (@${data.username})` : ''}</span>
      <Button variant="link" onClick={onClear}>
        Show all
      </Button>
    </p>
  );
}
