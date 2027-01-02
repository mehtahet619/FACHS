import type { DatabaseLike } from "./db/types";

// Begin on the first full Indian calendar day after the FACHS report.
const since = "2027-01-03T00:00:00+05:30";
const firstDay = new Date(since).toISOString();
const cacheMs = 10 * 60 * 1000;

async function readRegistrations(database: Pick<DatabaseLike, "get">, asOf: string) {
  if (asOf < firstDay) return { since, asOf, newVerified: 0 };
  const result = await database.get<{ count: string | number }>(
    `SELECT COUNT(*) AS count FROM "User"
     WHERE emailVerified = 1 AND createdAt >= ? AND createdAt <= ?
       AND emailVerifiedAt >= ? AND emailVerifiedAt <= ?`,
    firstDay, asOf, firstDay, asOf
  );
  const newVerified = Number(result?.count);
  if (!Number.isSafeInteger(newVerified) || newVerified < 0) throw new Error("Invalid registration count");
  return { since, asOf, newVerified };
}

export function communityRegistrations(database: Pick<DatabaseLike, "get">) {
  let cached: ReturnType<typeof readRegistrations> | undefined;
  let expires = 0;
  return () => {
    const now = Date.now();
    if (!cached || now >= expires) {
      const pending = readRegistrations(database, new Date(now).toISOString());
      cached = pending;
      expires = now + cacheMs;
      void pending.catch(() => { if (cached === pending) cached = undefined; });
    }
    return cached;
  };
}
