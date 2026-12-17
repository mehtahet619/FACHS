import { readFileSync } from "node:fs";
import path from "node:path";
import { Script } from "node:vm";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";

const frontend = path.resolve(__dirname, "../../../frontend");
const html = readFileSync(path.join(frontend, "index.html"), "utf8");
const app = new Script(readFileSync(path.join(frontend, "app.js"), "utf8"));
let dom: JSDOM;

function openApp(route: string, checkedIn: boolean) {
  dom = new JSDOM(html, { url: "https://fachs.fit" + route, runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom;
  const today = new Intl.DateTimeFormat("en-CA").format(new Date());
  const get = vi.fn(async (url: string): Promise<unknown> => {
    switch (url) {
      case "/auth/me": return { authenticated: true, user: { profileComplete: true } };
      case "/gym/today": return { checkedIn, attendance: checkedIn ? { method: "manual", checkedInAt: new Date().toISOString() } : null };
      case "/gym/history": return [];
      case "/gym/selected": return { gym: null };
      case "/workouts/plan": return {
        activePlan: { structureKey: "PPL", structureLabel: "Push Pull Legs" }, cycleStatus: "IN_PROGRESS",
        nextWorkout: { key: "push", label: "Push", muscles: ["chest"] },
      };
      case "/workouts/today": throw Object.assign(new Error("No workout"), { status: 404 });
      case "/equipment/gym-profile": return { gymTourCompleted: true, lastConfirmedDate: today, equipment: ["Bench"] };
      default: return {};
    }
  });
  const post = vi.fn(async (url: string) => {
    if (url === "/gym/checkin") checkedIn = true;
    if (url === "/workouts/generate") {
      checkedIn = false;
      throw Object.assign(new Error("Check in"), { status: 403, body: { code: "GYM_CHECKIN_REQUIRED" } });
    }
    return {};
  });
  Object.assign(window, { Api: { get, post } });
  app.runInContext(dom.getInternalVMContext());
  return { get, post, document: window.document, location: window.location };
}

describe("Workout attendance navigation", () => {
  afterEach(() => dom.window.close());

  it.each(["/workout", "/workouts"])("redirects %s before loading any workout or saved equipment", async route => {
    const { document, location, get, post } = openApp(route, false);
    await vi.waitFor(() => expect(document.getElementById("manual-btn")).toBeTruthy());
    expect(location.pathname).toBe("/gym");
    expect(document.querySelector(".nav-item.active")?.getAttribute("data-tab")).toBe("gym");
    expect(document.getElementById("workout-duration-minutes")).toBeNull();
    expect(get.mock.calls.flat()).not.toContain("/workouts/plan");
    expect(get.mock.calls.flat()).not.toContain("/workouts/today");
    expect(get.mock.calls.flat()).not.toContain("/equipment/gym-profile");
    expect(post).not.toHaveBeenCalled();
  });

  it("requires check-in on a tab tap, then resumes through the same-gym choice and handles a later expired check-in", async () => {
    const { document, location, post } = openApp("/friends", false);
    await vi.waitFor(() => expect(document.querySelector("#screen-friends.active")).toBeTruthy());
    document.querySelector<HTMLButtonElement>('[data-tab="workout"]')!.click();
    await vi.waitFor(() => expect(document.getElementById("manual-btn")).toBeTruthy());
    expect(location.pathname).toBe("/gym");
    expect(document.querySelector(".gym-choice-yes")).toBeNull();
    document.getElementById("manual-btn")!.click();
    await vi.waitFor(() => expect(document.querySelector(".gym-choice-yes")).toBeTruthy());
    document.querySelector<HTMLButtonElement>(".gym-choice-yes")!.click();
    await vi.waitFor(() => expect(document.querySelector(".equipment-picker-card button:enabled")).toBeTruthy());
    expect(location.pathname).toBe("/workout");
    expect(post.mock.calls.flat()).not.toContain("/workouts/generate");
    (document.getElementById("workout-duration-minutes") as HTMLInputElement).value = "45";
    document.querySelector<HTMLButtonElement>(".equipment-picker-card button")!.click();
    await vi.waitFor(() => expect(location.pathname).toBe("/gym"));
    expect(post.mock.calls.flat()).toContain("/workouts/generate");
    expect(document.querySelector(".equipment-picker-card")).toBeNull();
  });

  it("keeps generation unavailable when attendance cannot be verified and lets the member retry", async () => {
    const { document, get } = openApp("/friends", true);
    await vi.waitFor(() => expect(document.querySelector("#screen-friends.active")).toBeTruthy());
    get.mockRejectedValueOnce(new Error("Offline"));
    document.querySelector<HTMLButtonElement>('[data-tab="workout"]')!.click();
    await vi.waitFor(() => expect(document.getElementById("retry-workout-load")).toBeTruthy());
    expect(document.querySelector(".equipment-picker-card")).toBeNull();
    document.getElementById("retry-workout-load")!.click();
    await vi.waitFor(() => expect(document.querySelector(".equipment-picker-card button:enabled")).toBeTruthy());
  });

  it("ignores a delayed check after the member switches to a different tab", async () => {
    const { document, location, get } = openApp("/friends", false);
    await vi.waitFor(() => expect(document.querySelector("#screen-friends.active")).toBeTruthy());
    let resolveCheck!: (value: unknown) => void;
    const check = new Promise(resolve => { resolveCheck = resolve; });
    get.mockReturnValueOnce(check);
    document.querySelector<HTMLButtonElement>('[data-tab="workout"]')!.click();
    document.querySelector<HTMLButtonElement>('[data-tab="friends"]')!.click();
    resolveCheck({ checkedIn: false });
    await check;
    await new Promise(resolve => setImmediate(resolve));
    expect(location.pathname).toBe("/friends");
    expect(document.querySelector(".equipment-picker-card")).toBeNull();
  });
});
