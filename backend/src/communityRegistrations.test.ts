import { afterEach, expect, it, vi } from "vitest";
import { communityRegistrations } from "./communityRegistrations";

afterEach(() => { vi.useRealTimers(); });

it("counts only new verified accounts after 2 January in India and refreshes the aggregate", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-02T18:29:59.999Z"));
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  try {
    db.exec('CREATE TABLE "User" (createdAt TEXT, emailVerified INTEGER, emailVerifiedAt TEXT)');
    const insert = db.prepare('INSERT INTO "User" VALUES (?, ?, ?)');
    const before = "2027-01-02T18:29:59.999Z";
    const start = "2027-01-02T18:30:00.000Z";
    const later = "2027-01-03T11:00:00.000Z";
    insert.run(before, 1, before);
    insert.run(before, 1, start);
    insert.run(start, 1, start);
    insert.run(start, 0, null);
    insert.run(start, 0, start);
    insert.run(start, 1, later);
    const read = communityRegistrations({
      async get<T>(sql: string, ...params: unknown[]) {
        return db.prepare(sql).get(...params.map(String)) as T;
      }
    });
    expect((await read()).newVerified).toBe(0);
    vi.setSystemTime(new Date("2027-01-02T18:45:00.000Z"));
    const first = read();
    expect(read()).toBe(first);
    expect(await first).toEqual({
      asOf: "2027-01-02T18:45:00.000Z", since: "2027-01-03T00:00:00+05:30", newVerified: 1
    });
    vi.setSystemTime(new Date(later));
    expect((await read()).newVerified).toBe(2);
  } finally {
    db.close();
  }
});
