import express from "express";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { expect, it, vi } from "vitest";

it("shows the same lifetime XP to both linked accounts after a workout completes", async () => {
  vi.stubEnv("DATABASE_URL", "file::memory:");
  const { db } = await import("../db/client.js");
  const { friendsRouter } = await import("../modules/friends/routes.js");
  const { signAccessToken } = await import("../common/auth.js");
  await db.exec(readFileSync(path.resolve(__dirname, "../db/schema.sql"), "utf8"));
  const app = express();
  app.use(express.json());
  app.use("/friends", friendsRouter);
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise<void>(resolve => server.once("listening", resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/friends`;
    const now = new Date().toISOString();
    for (const id of ["a", "b", "unlinked"]) {
      await db.run('INSERT INTO "User" (id, email, createdAt, updatedAt) VALUES (?, ?, ?, ?)', id, `${id}@example.test`, now, now);
      await db.run(`INSERT INTO AuthSession (id, userId, refreshTokenHash, expiresAt, createdAt, lastUsedAt)
        VALUES (?, ?, 'test', ?, ?, ?)`, id, id, new Date(Date.now() + 60000).toISOString(), now, now);
    }
    async function request(id: string, endpoint: string, body?: object) {
      const response = await fetch(base + endpoint, {
        method: body ? "POST" : "GET",
        headers: { Authorization: `Bearer ${signAccessToken(id, id)}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(response.ok).toBe(true);
      return response.json();
    }
    // Eleven completed workouts with one consecutive training day, and one unfinished workout.
    for (const day of [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 20]) {
      const date = `2026-10-${String(day).padStart(2, "0")}T06:00:00Z`;
      await db.run(`INSERT INTO Workout (id, userId, focus, status, durationMin, createdAt, completedAt)
        VALUES (?, 'a', 'back', 'completed', 30, ?, ?)`, `w${day}`, date, date);
    }
    await db.run(`INSERT INTO Workout (id, userId, focus, durationMin, createdAt)
      VALUES ('pending', 'b', 'legs', 30, ?)`, now);

    const invite = await request("a", "/leaderboard");
    await request("b", "/accept-invite", { code: invite.inviteCode });
    async function checkBothViews(friendXp: number) {
      await Promise.all(["a", "b"].map(async viewer => {
        const { members } = await request(viewer, "/leaderboard");
        expect(members).toEqual([
          expect.objectContaining({ id: "a", xp: 1125, isYou: viewer === "a", inviteUrl: invite.inviteUrl }),
          expect.objectContaining({ id: "b", xp: friendXp, isYou: viewer === "b" }),
        ]);
      }));
    }
    await checkBothViews(0);
    await db.run("UPDATE Workout SET status='completed', completedAt=? WHERE id='pending'", now);
    await checkBothViews(100);
    expect((await request("b", "/leaderboard")).currentStreak).toBe(1);
    expect((await request("unlinked", "/leaderboard")).members).toEqual([
      expect.objectContaining({ id: "unlinked", xp: 0, isYou: true }),
    ]);

    // A legacy invite may arrive after the API has already served its first leaderboard.
    await db.run("INSERT INTO UserFriendInvite (id, inviterUserId, invitedUserId, createdAt) VALUES (?, ?, ?, ?)", "legacy", "unlinked", "a", now);
    const restored = await request("a", "/leaderboard");
    expect(restored.members.map((m: { id: string; xp: number }) => [m.id, m.xp])).toEqual([
      ["a", 1125], ["b", 100], ["unlinked", 0],
    ]);
    const legacyViewer = await request("unlinked", "/leaderboard");
    expect(legacyViewer.members.map((m: { id: string }) => m.id)).toEqual(["a", "unlinked"]);
    expect(await request("unlinked", "/accept-invite", { code: invite.inviteCode })).toMatchObject({ alreadyLinked: true });
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    vi.unstubAllEnvs();
  }
});
