import { and, between, eq } from "drizzle-orm";

const CHUNK = 1000;

// Replaces one source's rows for [from, to] in a single transaction, so a
// re-sync never leaves stale or duplicate rows behind.
export async function replaceWindow(tx, table, { sourceId, from, to, rows }) {
  await tx.delete(table).where(and(eq(table.sourceId, sourceId), between(table.date, from, to)));
  for (let i = 0; i < rows.length; i += CHUNK) {
    await tx.insert(table).values(rows.slice(i, i + CHUNK));
  }
  return rows.length;
}

// Groups rows by key and merges each group with `merge(acc, row)`.
export function groupBy(rows, keyOf, init, merge) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    const acc = groups.get(key) ?? init(row);
    merge(acc, row);
    groups.set(key, acc);
  }
  return [...groups.values()];
}
