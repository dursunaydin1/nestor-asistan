import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Member } from '../../data/db.ts';

export function useMembers(): Map<string, Member> {
  const members = useLiveQuery(() => db.members.toArray(), []);
  return new Map((members ?? []).map((member) => [member.id, member]));
}

export function usePendingIds(table: string): Set<string> {
  const ids = useLiveQuery(
    async () =>
      (await db.outbox.where('table').equals(table).toArray()).map((entry) => entry.rowId),
    [table],
  );
  return new Set(ids ?? []);
}
