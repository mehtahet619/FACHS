import { readFileSync } from "node:fs";
import path from "node:path";
import { JSDOM } from "jsdom";
import { describe, expect, it, vi } from "vitest";

const script = readFileSync(path.resolve(__dirname, "../../../frontend/gamification.js"), "utf8");

describe("Rewards & Friends screen", () => {
  it("refreshes a visible friend's XP without reopening the tab and skips hidden screens", async () => {
    const dom = new JSDOM('<div id="screen-friends" class="screen active"><div id="friends-content"></div></div>', {
      url: "https://fachs.fit/friends", runScripts: "outside-only", pretendToBeVisual: true,
    });
    const { window } = dom;
    let friendXp = 100;
    const get = vi.fn(async (url: string) => {
      expect(url).toBe("/friends/leaderboard");
      return { members: [
        { id: "a", name: "A", isYou: true, xp: 1125 },
        { id: "b", name: "B", isYou: false, xp: friendXp },
      ], currentStreak: 0 };
    });
    window.AuthState = { status: "AUTHENTICATED", generation: 1, user: { id: "a" } };
    window.Api = { get };
    const interval = vi.spyOn(window, "setInterval");
    try {
      window.eval(script);
      const xp = () => Array.from(window.document.querySelectorAll(".fitos-friend-stats"), el => el.textContent);
      await vi.waitFor(() => expect(xp()).toEqual(["1,125 XP", "100 XP"]));
      expect(window.document.getElementById("fitos-gamification-xp")?.textContent).toBe(xp()[0]);

      const tick = interval.mock.calls[0]?.[0];
      if (typeof tick !== "function") throw new Error("The open leaderboard never checks for newly earned friend XP");
      friendXp = 225;
      tick();
      await vi.waitFor(() => expect(xp()).toEqual(["1,125 XP", "225 XP"]));

      get.mockClear();
      window.document.getElementById("screen-friends")!.classList.remove("active");
      tick();
      expect(get).not.toHaveBeenCalled();
    } finally {
      dom.window.close();
    }
  });

  it("ignores a late response after switching accounts", async () => {
    const dom = new JSDOM('<div id="screen-friends" class="active"><div id="friends-content"></div></div>', {
      url: "https://fachs.fit/friends", runScripts: "outside-only", pretendToBeVisual: true,
    });
    const { window } = dom;
    let release!: (board: object) => void;
    const delayed = new Promise(resolve => { release = resolve; });
    const get = vi.fn().mockReturnValueOnce(delayed).mockResolvedValueOnce({
      members: [{ id: "b", name: "B", isYou: true, xp: 100 }],
    });
    const auth = { status: "AUTHENTICATED", generation: 1, user: { id: "a" } };
    window.AuthState = auth;
    window.Api = { get };
    try {
      window.eval(script);
      expect(get).toHaveBeenCalledTimes(1);
      auth.generation++;
      auth.user = { id: "b" };
      window.dispatchEvent(new window.Event("fitos:authenticated"));
      const xp = () => window.document.getElementById("fitos-gamification-xp")?.textContent;
      await vi.waitFor(() => expect(xp()).toBe("100 XP"));
      release({ members: [{ id: "a", name: "A", isYou: true, xp: 1125 }] });
      await delayed;
      expect(xp()).toBe("100 XP");
      expect(window.document.querySelector(".fitos-friend-name")?.textContent).toBe("B (You)");
    } finally {
      dom.window.close();
    }
  });
});
