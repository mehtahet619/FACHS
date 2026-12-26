import { readFileSync } from "node:fs";
import path from "node:path";
import { JSDOM } from "jsdom";
import { describe, expect, it, vi } from "vitest";

const script = readFileSync(path.resolve(__dirname, "../../../frontend/gamification.js"), "utf8");

describe("Rewards & Friends screen", () => {
  it.each([
    { xp: 0, level: 1, progress: 0, remaining: 500, percent: "0%" },
    { xp: 2175, level: 5, progress: 175, remaining: 325, percent: "35%" },
    { xp: 2500, level: 6, progress: 0, remaining: 500, percent: "0%" },
  ])("shows the signed-in member's level progress at $xp XP", async ({ xp, level, progress, remaining, percent }) => {
    const dom = new JSDOM('<div id="screen-friends" class="active"><div id="friends-content"></div></div>', {
      url: "https://fachs.fit/friends", runScripts: "outside-only", pretendToBeVisual: true,
    });
    const { window } = dom;
    window.AuthState = { status: "AUTHENTICATED", generation: 1, user: { id: "self" } };
    window.Api = { get: async () => ({
      members: [
        { id: "other", name: "Sam", xp: 3000, isYou: false },
        { id: "self", name: "Het Mehta", xp, isYou: true },
      ],
      currentStreak: 3,
    }) };
    try {
      window.eval(script);
      const doc = window.document;
      await vi.waitFor(() => expect(doc.querySelector(".is-you .fitos-friend-avatar")?.textContent).toBe("HM"));
      expect(doc.querySelector("#fitos-gamification-level")?.textContent).toBe(`Level ${level} · Rank #2`);
      expect(doc.querySelector("#fitos-gamification-consistency")?.textContent).toBe("3-day streak");
      const track = doc.querySelector('[role="progressbar"]')!;
      expect(track.getAttribute("aria-valuemax")).toBe("500");
      expect(track.getAttribute("aria-valuenow")).toBe(String(progress));
      expect(track.getAttribute("aria-valuetext")).toBe(`${remaining} XP to Level ${level + 1}`);
      expect(doc.querySelector(".reward-percent")?.textContent).toBe(percent);
      expect(doc.querySelector<HTMLElement>("#fitos-gamification-progress")?.style.width).toBe(percent);
    } finally {
      dom.window.close();
    }
  });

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

  it("connects a friend's invite from the self-only view and renders a ranked zero-XP card", async () => {
    const dom = new JSDOM('<div id="screen-friends" class="active"><div id="friends-content"></div></div>', {
      url: "https://fachs.fit/friends", runScripts: "outside-only", pretendToBeVisual: true,
    });
    const { window } = dom;
    const code = "a".repeat(36);
    const mine = { id: "self", name: "Het", xp: 1975, isYou: true };
    const friend = { id: "friend", name: "Sam", xp: 0, isYou: false };
    const inviteUrl = "https://fachs.fit/?invite=" + "b".repeat(36);
    let linked = false;
    const get = vi.fn(async () => ({ members: linked ? [mine, friend] : [mine], inviteUrl }));
    const post = vi.fn(async () => { linked = true; return { linked }; });
    const share = vi.fn().mockResolvedValue(undefined);
    Object.assign(window.navigator, { share });
    window.AuthState = { status: "AUTHENTICATED", generation: 1, user: { id: "self" } };
    window.Api = { get, post };
    try {
      window.eval(script);
      const doc = window.document;
      await vi.waitFor(() => expect(doc.querySelector(".fitos-friends-empty")?.textContent).toContain("No friends linked"));
      expect(doc.getElementById("fitos-gamification-level")?.textContent).toBe("Level 4 · Rank #1");
      doc.getElementById("fitos-gamification-share")!.click();
      expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: inviteUrl }));
      expect(get).toHaveBeenCalledTimes(1);
      const input = doc.querySelector<HTMLInputElement>("#fitos-friend-link")!;
      input.value = "https://fachs.fit/?invite=" + code;
      input.form!.dispatchEvent(new window.Event("submit", { cancelable: true }));
      await vi.waitFor(() => expect(doc.querySelectorAll(".fitos-friend-card")).toHaveLength(2));
      expect(post).toHaveBeenCalledWith("/friends/accept-invite", { code });
      const card = doc.querySelector(".fitos-friend-card:not(.is-you)")!;
      expect(card.querySelector(".fitos-friend-name")?.textContent).toBe("Sam");
      expect(card.querySelector(".fitos-friend-rank")?.textContent).toBe("#2");
      expect(card.querySelector(".fitos-friend-stats")?.textContent).toBe("0 XP");
      expect(doc.querySelector(".fitos-friends-empty")).toBeNull();
    } finally {
      dom.window.close();
    }
  });

  it("preserves a shared invite when a signed-out visitor moves sign-in to a fresh tab", async () => {
    const code = "a".repeat(36);
    const html = readFileSync(path.resolve(__dirname, "../../../frontend/index.html"), "utf8");
    const app = readFileSync(path.resolve(__dirname, "../../../frontend/app.js"), "utf8");
    const tabs: JSDOM[] = [];
    const friend = { id: "f", name: "Friend", isYou: true, xp: 0 };
    const owner = { id: "o", name: "Inviter", isYou: false, xp: 1975 };
    let connected = false;
    function open(url: string) {
      const tab = new JSDOM(html, { url, runScripts: "outside-only", pretendToBeVisual: true });
      tabs.push(tab);
      const w = tab.window;
      w.Api = {
        clearTokens: () => {},
        get: async (route: string) => {
          if (route === "/auth/me") return { authenticated: false };
          if (route === "/friends/leaderboard") return { members: connected ? [owner, friend] : [friend] };
          return {};
        },
        post: async (route: string, body: { code?: string }) => {
          if (route === "/auth/login") return { user: { id: "f", profileComplete: true } };
          if (route === "/friends/accept-invite" && body.code === code) connected = true;
          return { linked: connected };
        },
      };
      w.eval(app);
      w.eval(script);
      return w;
    }
    try {
      const chatBrowser = open("https://fachs.fit/?invite=" + code);
      await vi.waitFor(() => expect(chatBrowser.location.pathname).toBe("/login"));
      expect(chatBrowser.location.search).toBe("?invite=" + code);
      const browser = open(chatBrowser.location.href);
      await vi.waitFor(() => expect(browser.document.querySelector<HTMLButtonElement>("#auth-submit")?.disabled).toBe(false));
      browser.document.querySelector<HTMLInputElement>("#auth-email")!.value = "friend@example.test";
      browser.document.querySelector<HTMLInputElement>("#auth-password")!.value = "test-fixture";
      browser.document.getElementById("auth-submit")!.click();
      await vi.waitFor(() => expect(browser.document.querySelectorAll(".fitos-friend-card")).toHaveLength(2));
      expect(browser.location.pathname).toBe("/friends");
      expect(browser.document.getElementById("fitos-gamification-level")?.textContent).toBe("Level 1 · Rank #2");
      expect(browser.document.querySelector(".fitos-friend-card.is-you .fitos-friend-stats")?.textContent).toBe("0 XP");
    } finally {
      tabs.forEach(tab => tab.window.close());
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
