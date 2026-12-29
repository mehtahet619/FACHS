import { readFileSync } from "node:fs";
import path from "node:path";
import { Script } from "node:vm";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";

const frontend = path.resolve(__dirname, "../../../frontend");
const html = readFileSync(path.join(frontend, "index.html"), "utf8");
const setup = new Script(readFileSync(path.join(frontend, "personalize.js"), "utf8"));
const app = new Script(readFileSync(path.join(frontend, "app.js"), "utf8"));
let dom: JSDOM;

const session = {
  id: "session", status: "pending", focus: "Push", durationMin: 45,
  exercises: [{ workoutExerciseId: "press", exerciseName: "Bench press", targetSets: 3, repRangeLow: 8, repRangeHigh: 12 }],
};

function pendingResponse() {
  let resolve!: (value: unknown) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<unknown>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

function openApp(route: string, checkedIn: boolean, options: {
  pending?: Record<string, Promise<unknown>>;
  workout?: object;
  plan?: object;
  confirmed?: boolean;
  expired?: boolean;
  authenticated?: boolean;
} = {}) {
  dom = new JSDOM(html, { url: "https://fachs.fit" + route, runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom;
  const today = new Intl.DateTimeFormat("en-CA").format(new Date());
  const get = vi.fn(async (url: string): Promise<unknown> => {
    if (options.pending?.[url]) return options.pending[url];
    switch (url) {
      case "/auth/me": return { authenticated: options.authenticated ?? true, user: { profileComplete: true } };
      case "/gym/today": return { checkedIn, attendance: checkedIn ? { method: "manual", checkedInAt: new Date().toISOString() } : null };
      case "/gym/history": return [];
      case "/workouts/plan": return options.plan ?? {
        activePlan: { structureKey: "PPL", structureLabel: "Push Pull Legs" }, cycleStatus: "IN_PROGRESS",
        nextWorkout: { key: "push", label: "Push", muscles: ["chest"] },
      };
      case "/workouts/today":
        if (options.workout) return options.workout;
        throw Object.assign(new Error("No workout"), { status: 404 });
      case "/equipment/gym-profile": return { gymTourCompleted: true, lastConfirmedDate: options.confirmed === false ? null : today, equipment: ["Bench"] };
      default: return {};
    }
  });
  const post = vi.fn(async (url: string): Promise<unknown> => {
    if (url === "/gym/checkin") checkedIn = true;
    if (url === "/workouts/generate") {
      if (!options.expired) return { workout: session, exercises: session.exercises };
      checkedIn = false;
      throw Object.assign(new Error("Check in"), { status: 403, body: { code: "GYM_CHECKIN_REQUIRED" } });
    }
    return {};
  });
  Object.assign(window, { Api: { get, post, clearTokens: vi.fn() } });
  setup.runInContext(dom.getInternalVMContext());
  app.runInContext(dom.getInternalVMContext());
  return { get, post, document: window.document, location: window.location };
}

describe("Workout attendance navigation", () => {
  afterEach(() => dom.window.close());

  it("mounts the planner on the tab click and keeps early edits as each request settles", async () => {
    const plan = pendingResponse();
    const today = pendingResponse();
    const gym = pendingResponse();
    const { get, post, document } = openApp("/friends", true, { pending: {
      "/workouts/plan": plan.promise, "/workouts/today": today.promise,
      "/equipment/gym-profile": gym.promise, "/user/profile": pendingResponse().promise,
    } });
    await vi.waitFor(() => expect(document.querySelector("#screen-friends.active")).toBeTruthy());
    document.querySelector<HTMLButtonElement>('[data-tab="workout"]')!.click();
    for (const selector of [".workout-plan-card .circular-progress", ".workout-next-plan-card", "#workout-scan-btn:enabled",
      "#workout-duration-minutes:enabled", "#build-workout-btn:disabled", "#workout-order-preview"]) {
      expect(document.querySelector(selector)).toBeTruthy();
    }
    expect(get.mock.calls.flat()).toEqual(expect.arrayContaining([
      "/workouts/plan", "/gym/today", "/equipment/gym-profile", "/user/profile",
    ]));
    expect(get.mock.calls.flat()).not.toContain("/workouts/today");
    const input = document.querySelector<HTMLInputElement>("#workout-duration-minutes")!;
    input.value = "45";
    input.dispatchEvent(new dom.window.Event("input"));
    const push = { key: "push", label: "Push", muscles: ["chest"] };
    plan.resolve({
      activePlan: { structureKey: "PPL", structureLabel: "Push Pull Legs" }, cycleStatus: "IN_PROGRESS",
      nextWorkout: push, units: [push], currentIndex: 0, cycleId: "cycle",
    });
    await vi.waitFor(() => expect(document.getElementById("workout-selected-targets")?.textContent).toContain("chest"));
    expect(get.mock.calls.flat()).toContain("/workouts/today");
    expect(document.querySelector("#build-workout-btn:disabled")).toBeTruthy();
    today.resolve(null);
    await vi.waitFor(() => expect(document.getElementById("workout-order-preview")).toBeNull());
    expect(document.querySelector("#build-workout-btn:disabled")).toBeTruthy();
    gym.resolve({ gymTourCompleted: true, lastConfirmedDate: new Intl.DateTimeFormat("en-CA").format(new Date()), equipment: ["Bench"] });
    await vi.waitFor(() => expect(document.querySelector("#build-workout-btn:enabled")).toBeTruthy());
    expect(document.getElementById(input.id)).toBe(input);
    expect(input.value).toBe("45");
    expect(post).not.toHaveBeenCalled();
  });

  it("adds late cardio guidance without replacing the timer or the set being edited", async () => {
    const profile = pendingResponse();
    const { document } = openApp("/workout", true, { workout: session, pending: { "/user/profile": profile.promise } });
    await vi.waitFor(() => expect(document.getElementById("log-workout-set")).toBeTruthy());
    const reps = document.querySelector<HTMLInputElement>("#workout-set-reps")!;
    const timer = document.getElementById("workout-countdown");
    expect(timer).toBeTruthy();
    reps.value = "11";
    profile.resolve({ primaryGoal: "strength", daysPerWeek: 4 });
    await vi.waitFor(() => expect(document.getElementById("start-goal-cardio")).toBeTruthy());
    expect(document.getElementById("workout-countdown")).toBe(timer);
    expect(document.getElementById("workout-set-reps")).toBe(reps);
    expect(reps.value).toBe("11");
  });

  it("returns to an active workout with no reads and preserves the timer, logged sets and draft reps", async () => {
    const { document, get, post } = openApp("/workout", true, { workout: session });
    await vi.waitFor(() => expect(document.getElementById("log-workout-set")).toBeTruthy());
    document.getElementById("log-workout-set")!.click();
    const input = document.querySelector<HTMLInputElement>("#workout-set-reps")!;
    input.value = "9";
    const timer = document.getElementById("workout-countdown");
    get.mockClear();
    for (let i = 0; i < 3; i++) {
      document.querySelector<HTMLButtonElement>('[data-tab="friends"]')!.click();
      document.querySelector<HTMLButtonElement>('[data-tab="workout"]')!.click();
      expect(document.getElementById("workout-set-reps")).toBe(input);
      expect(input.value).toBe("9");
      expect(document.getElementById("workout-countdown")).toBe(timer);
      expect(document.querySelector(".workout-exercise-list")?.textContent).toContain("1/3 sets");
      expect(document.querySelector("#complete-workout-btn:enabled")).toBeTruthy();
    }
    await new Promise(resolve => setImmediate(resolve));
    expect(get).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it.each([true, false])("reuses a planner without a session when checkedIn is %s", async checkedIn => {
    const { document, get, post } = openApp("/workouts", checkedIn);
    const expected = checkedIn ? "#build-workout-btn:enabled" : "#workout-check-in-action";
    await vi.waitFor(() => expect(document.querySelector(expected)).toBeTruthy());
    const input = document.querySelector<HTMLInputElement>("#workout-duration-minutes")!;
    input.value = "50";
    get.mockClear();
    document.querySelector<HTMLButtonElement>('[data-tab="friends"]')!.click();
    document.querySelector<HTMLButtonElement>('[data-tab="workout"]')!.click();
    expect(document.querySelector(expected)).toBeTruthy();
    expect(document.querySelector<HTMLInputElement>("#workout-duration-minutes")!.value).toBe("50");
    expect(document.querySelector<HTMLButtonElement>("#build-workout-btn")!.disabled).toBe(!checkedIn);
    expect(get).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it("shares pending reads during rapid navigation and fetches the session once after the plan", async () => {
    const plan = pendingResponse();
    const { document, get } = openApp("/workout", true, { pending: { "/workouts/plan": plan.promise } });
    await vi.waitFor(() => expect(document.getElementById("workout-duration-minutes")).toBeTruthy());
    document.querySelector<HTMLInputElement>("#workout-duration-minutes")!.value = "35";
    document.querySelector<HTMLButtonElement>('[data-tab="friends"]')!.click();
    document.querySelector<HTMLButtonElement>('[data-tab="workout"]')!.click();
    expect(get.mock.calls.flat()).not.toContain("/workouts/today");
    plan.resolve({ activePlan: { structureLabel: "Push Pull Legs" }, cycleStatus: "IN_PROGRESS",
      nextWorkout: { label: "Push", muscles: ["chest"] } });
    await vi.waitFor(() => expect(document.querySelector("#build-workout-btn:enabled")).toBeTruthy());
    expect(document.querySelector<HTMLInputElement>("#workout-duration-minutes")!.value).toBe("35");
    for (const path of ["/gym/today", "/workouts/plan", "/workouts/today", "/equipment/gym-profile", "/user/profile"]) {
      expect(get.mock.calls.filter(([url]) => url === path)).toHaveLength(1);
    }
  });

  it("asks again after cancellation and submits only this session's sleep and stress", async () => {
    const { document, post } = openApp("/workout", true);
    const click = (selector:string) => document.querySelector<HTMLElement>(selector)!.click();
    await vi.waitFor(() => expect(document.querySelector("#build-workout-btn:enabled")).toBeTruthy());
    document.querySelector<HTMLInputElement>("#workout-duration-minutes")!.value = "45";
    click("#build-workout-btn");
    click('dialog [value="8_plus"]');
    click("dialog .fp-close");
    await vi.waitFor(() => expect(document.querySelector("#build-workout-btn:enabled")).toBeTruthy());
    expect(post).not.toHaveBeenCalled();
    click("#build-workout-btn");
    expect(document.querySelector("dialog :checked")).toBeNull();
    click('dialog [value="5_6"]');
    click('dialog [value="high"]');
    click("dialog .fp-primary");
    await vi.waitFor(() => expect(post).toHaveBeenCalledWith("/workouts/generate",
      expect.objectContaining({checkIn: {sleep:"5_6", stress:"high"}}), expect.anything()));
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("reuses a generated workout instead of the previous empty session, including after camera cleanup", async () => {
    const { document, get } = openApp("/workout", true);
    await vi.waitFor(() => expect(document.querySelector("#build-workout-btn:enabled")).toBeTruthy());
    document.querySelector<HTMLInputElement>("#workout-duration-minutes")!.value = "45";
    document.getElementById("build-workout-btn")!.click();
    document.querySelector<HTMLButtonElement>("[data-skip]")!.click();
    await vi.waitFor(() => expect(document.getElementById("log-workout-set")).toBeTruthy());
    get.mockClear();
    const stop = vi.fn();
    Object.defineProperty(dom.window.navigator, "mediaDevices", { value: {
      getUserMedia: async () => ({ getTracks: () => [{ stop }] }),
    } });
    document.getElementById("workout-scan-btn")!.click();
    await vi.waitFor(() => expect(document.querySelector("#eq-scan-capture:enabled")).toBeTruthy());
    document.querySelector<HTMLButtonElement>('[data-tab="friends"]')!.click();
    expect(stop).toHaveBeenCalledOnce();
    document.querySelector<HTMLButtonElement>('[data-tab="workout"]')!.click();
    await vi.waitFor(() => expect(document.getElementById("log-workout-set")).toBeTruthy());
    expect(document.querySelector(".workout-exercise-list")?.textContent).toContain("Bench press");
    expect(get).not.toHaveBeenCalled();
  });

  it("drops yesterday's session and checks the new day's attendance on return", async () => {
    const { document, get } = openApp("/workout", true, { workout: session });
    await vi.waitFor(() => expect(document.getElementById("log-workout-set")).toBeTruthy());
    document.querySelector<HTMLButtonElement>('[data-tab="friends"]')!.click();
    vi.spyOn(dom.window.Date.prototype, "getDate").mockReturnValue(new Date().getDate() === 1 ? 2 : 1);
    get.mockClear();
    get.mockResolvedValueOnce({ checkedIn: false });
    document.querySelector<HTMLButtonElement>('[data-tab="workout"]')!.click();
    expect(document.querySelector("#log-workout-set, #complete-workout-btn")).toBeNull();
    await vi.waitFor(() => expect(document.getElementById("workout-check-in-action")).toBeTruthy());
    expect(get.mock.calls.flat()).toContain("/gym/today");
    expect(get.mock.calls.flat()).toContain("/workouts/today");
    expect(document.querySelector("#log-workout-set, #complete-workout-btn")).toBeNull();
  });

  it("waits for a finish in progress, then caches the completed day instead of reopening the session", async () => {
    const options = { workout: session, plan: { dailyWorkoutLocked: false } };
    const { document, get, post } = openApp("/workout", true, options);
    await vi.waitFor(() => expect(document.getElementById("complete-workout-btn")).toBeTruthy());
    const finish = pendingResponse();
    post.mockReturnValueOnce(finish.promise);
    get.mockClear();
    document.getElementById("complete-workout-btn")!.click();
    document.querySelector<HTMLButtonElement>('[data-tab="friends"]')!.click();
    document.querySelector<HTMLButtonElement>('[data-tab="workout"]')!.click();
    expect(document.getElementById("complete-workout-btn")).toBeNull();
    expect(get).not.toHaveBeenCalled();
    options.plan.dailyWorkoutLocked = true;
    finish.resolve({ status: "completed" });
    await vi.waitFor(() => expect(document.querySelector(".workout-day-complete-card")).toBeTruthy());
    expect(get.mock.calls.flat()).toContain("/workouts/plan");
    get.mockClear();
    document.querySelector<HTMLButtonElement>('[data-tab="friends"]')!.click();
    document.querySelector<HTMLButtonElement>('[data-tab="workout"]')!.click();
    expect(document.querySelector(".workout-day-complete-card")).toBeTruthy();
    expect(document.querySelector("#log-workout-set, #complete-workout-btn")).toBeNull();
    expect(get).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("keeps the scanner and duration available after a failed plan request and retries safely", async () => {
    const plan = pendingResponse();
    const pending: Record<string, Promise<unknown>> = { "/workouts/plan": plan.promise };
    const { document, post } = openApp("/workout", true, { pending });
    await vi.waitFor(() => expect(document.getElementById("workout-duration-minutes")).toBeTruthy());
    document.querySelector<HTMLInputElement>("#workout-duration-minutes")!.value = "35";
    plan.reject(new Error("Offline"));
    await vi.waitFor(() => expect(document.getElementById("retry-workout-load")).toBeTruthy());
    expect(document.querySelector("#workout-scan-btn:enabled")).toBeTruthy();
    expect(document.querySelector("#build-workout-btn:disabled")).toBeTruthy();
    delete pending["/workouts/plan"];
    document.getElementById("retry-workout-load")!.click();
    await vi.waitFor(() => expect(document.querySelector("#build-workout-btn:enabled")).toBeTruthy());
    expect(document.querySelector<HTMLInputElement>("#workout-duration-minutes")!.value).toBe("35");
    expect(post).not.toHaveBeenCalled();
  });

  it("clears a cached session and ignores late responses when the account changes", async () => {
    const profile = pendingResponse();
    const { document, get } = openApp("/workout", true, { workout: session, pending: { "/user/profile": profile.promise } });
    await vi.waitFor(() => expect(document.getElementById("log-workout-set")).toBeTruthy());
    document.querySelector<HTMLButtonElement>('[data-tab="friends"]')!.click();
    new Script('AuthState.authenticated({ id: "another-member", profileComplete: true })').runInContext(dom.getInternalVMContext());
    profile.resolve({ primaryGoal: "strength" });
    await new Promise(resolve => setImmediate(resolve));
    expect(document.getElementById("workout-content")?.textContent).toBe("");
    get.mockClear();
    get.mockResolvedValueOnce({ checkedIn: false });
    document.querySelector<HTMLButtonElement>('[data-tab="workout"]')!.click();
    expect(document.getElementById("workout-content")?.textContent).not.toContain("Bench press");
    await vi.waitFor(() => expect(document.getElementById("workout-check-in-action")).toBeTruthy());
    expect(get.mock.calls.flat()).toContain("/workouts/plan");
    expect(document.querySelector("#log-workout-set, #workout-countdown")).toBeNull();
  });

  it("releases the camera if access arrives after leaving the tab", async () => {
    const { document } = openApp("/workout", true, { pending: { "/workouts/plan": pendingResponse().promise } });
    const camera = pendingResponse();
    const stop = vi.fn();
    Object.defineProperty(dom.window.navigator, "mediaDevices", { value: { getUserMedia: () => camera.promise } });
    await vi.waitFor(() => expect(document.getElementById("workout-scan-btn")).toBeTruthy());
    document.getElementById("workout-scan-btn")!.click();
    expect(document.querySelector("#eq-scan-capture:disabled")).toBeTruthy();
    document.querySelector<HTMLButtonElement>('[data-tab="friends"]')!.click();
    camera.resolve({ getTracks: () => [{ stop }] });
    await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce());
    expect(document.querySelector("#workout-scan-area video")).toBeNull();
  });

  it.each(["/workout", "/workouts"])("shows %s with a disabled build action before check-in", async route => {
    const { document, location, get, post } = openApp(route, false);
    await vi.waitFor(() => expect(document.getElementById("workout-check-in-action")).toBeTruthy());
    expect(location.pathname).toBe(route);
    expect(document.querySelector(".nav-item.active")?.getAttribute("data-tab")).toBe("workout");
    expect(document.querySelector(".workout-plan-card")?.textContent).toContain("Push Pull Legs");
    expect(document.getElementById("workout-selected-targets")?.textContent).toContain("chest");
    expect(document.getElementById("workout-scan-btn")).toBeTruthy();
    expect(document.querySelector("#workout-duration-minutes:enabled")).toBeTruthy();
    expect(document.querySelector(".equipment-picker-card")?.textContent).toContain("Saved gym profile");
    expect(document.querySelector(".equipment-picker-card")?.textContent).toContain("Check in before generating");
    expect(document.querySelector("#build-workout-btn:disabled")).toBeTruthy();
    document.getElementById("build-workout-btn")!.click();
    expect(get.mock.calls.flat()).not.toContain("/workouts/exercises-for-next");
    expect(post).not.toHaveBeenCalled();
  });

  it("keeps personal workout details behind account login", async () => {
    const { document, location, get } = openApp("/workout", false, { authenticated: false });
    await vi.waitFor(() => expect(location.pathname).toBe("/login"));
    expect(get.mock.calls.flat()).not.toContain("/workouts/plan");
    expect(document.querySelector(".workout-plan-card")).toBeNull();
  });

  it("opens Workout from Gym, preserves choices through check-in and builds only on request", async () => {
    const choices = [
      { key: "chest", label: "Chest", muscles: ["chest"] },
      { key: "back", label: "Back", muscles: ["back"] },
    ];
    const { document, location, post } = openApp("/gym", false, { plan: {
      activePlan: { structureKey: "INDIVIDUAL", structureLabel: "Individual" }, cycleStatus: "IN_PROGRESS",
      cycleId: "cycle", currentIndex: 0, nextWorkout: choices[0], remainingWorkouts: choices,
    } });
    await vi.waitFor(() => expect(document.getElementById("manual-btn")).toBeTruthy());
    document.querySelector<HTMLButtonElement>('[data-tab="workout"]')!.click();
    await vi.waitFor(() => expect(document.getElementById("workout-check-in-action")).toBeTruthy());
    expect(location.pathname).toBe("/workout");
    expect(document.querySelector(".gym-choice-yes")).toBeNull();
    document.querySelector<HTMLButtonElement>('[data-unit-key="back"]')!.click();
    const input = document.querySelector<HTMLInputElement>("#workout-duration-minutes")!;
    input.value = "45";
    input.dispatchEvent(new dom.window.Event("input"));
    expect(post).not.toHaveBeenCalled();
    document.getElementById("workout-check-in-action")!.click();
    await vi.waitFor(() => expect(document.getElementById("manual-btn")).toBeTruthy());
    expect(location.pathname).toBe("/gym");
    document.getElementById("manual-btn")!.click();
    await vi.waitFor(() => expect(document.querySelector(".gym-choice-yes")).toBeTruthy());
    document.querySelector<HTMLButtonElement>(".gym-choice-yes")!.click();
    await vi.waitFor(() => expect(document.querySelector("#build-workout-btn:enabled")).toBeTruthy());
    expect(location.pathname).toBe("/workout");
    expect(document.querySelector<HTMLInputElement>("#workout-duration-minutes")!.value).toBe("45");
    expect(document.getElementById("workout-selected-focus")?.textContent).toBe("Back");
    expect(post.mock.calls.flat()).not.toContain("/workouts/generate");
    document.getElementById("build-workout-btn")!.click();
    document.querySelector<HTMLButtonElement>("[data-skip]")!.click();
    await vi.waitFor(() => expect(document.getElementById("log-workout-set")).toBeTruthy());
    expect(post).toHaveBeenCalledWith("/workouts/generate", {
      focus: "Back", durationMinutes: 45, equipmentMode: "USER_EQUIPMENT", checkIn: {sleep:"skip",stress:"skip"},
    }, expect.anything());
  });

  it("keeps the check-in prompt ahead of equipment confirmation", async () => {
    const { document, post } = openApp("/workout", false, { confirmed: false });
    await vi.waitFor(() => expect(document.getElementById("workout-check-in-action")).toBeTruthy());
    expect(document.querySelector(".equipment-picker-card")?.textContent).not.toContain("Go to Gym Scan");
    expect(document.querySelector("#build-workout-btn:disabled")).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it("still asks for equipment confirmation after check-in if today's gym is unconfirmed", async () => {
    const { document, post } = openApp("/workout", true, { confirmed: false });
    await vi.waitFor(() => expect(document.getElementById("build-workout-btn")?.textContent).toBe("Go to Gym Scan"));
    expect(document.getElementById("workout-check-in-action")).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it.each([false, true])("shows only manual attendance and history when checkedIn is %s", async checkedIn => {
    const { document, get } = openApp("/gym", checkedIn);
    await vi.waitFor(() => expect(document.getElementById("manual-btn")).toBeTruthy());
    const gym = document.getElementById("gym-content")!;
    expect(gym.querySelectorAll("button")).toHaveLength(1);
    expect(gym.querySelector<HTMLButtonElement>("#manual-btn")?.disabled).toBe(checkedIn);
    expect(gym.textContent).toContain("History (last 30)");
    expect(gym.textContent).not.toMatch(/Scan QR|Gym crowd intelligence/i);
    expect(gym.querySelector("#scan-area, .gym-intelligence-card")).toBeNull();
    expect(get.mock.calls.flat().filter(url => url.startsWith("/gym/")).sort())
      .toEqual(["/gym/history", "/gym/today"]);
  });

  it("allows a failed manual check-in to be retried and returns to Workout without auto-generating", async () => {
    const { document, location, post } = openApp("/gym", false);
    await vi.waitFor(() => expect(document.getElementById("manual-btn")).toBeTruthy());
    post.mockRejectedValueOnce(new Error("Offline"));
    const button = document.querySelector<HTMLButtonElement>("#manual-btn")!;
    button.click();
    expect(button.disabled).toBe(true);
    await vi.waitFor(() => expect(document.querySelector("#gym-content [role=alert]")?.textContent).toBe("Offline"));
    expect(button.disabled).toBe(false);
    button.click();
    await vi.waitFor(() => expect(document.querySelector(".gym-choice-yes")).toBeTruthy());
    expect(post).toHaveBeenCalledWith("/gym/checkin", { method: "manual" });
    expect(post).toHaveBeenCalledTimes(2);
    document.querySelector<HTMLButtonElement>(".gym-choice-yes")!.click();
    await vi.waitFor(() => expect(document.querySelector("#build-workout-btn:enabled")).toBeTruthy());
    expect(location.pathname).toBe("/workout");
    expect(post.mock.calls.flat()).not.toContain("/workouts/generate");
  });

  it("retains a completed day's lock before check-in", async () => {
    const { document, location, post } = openApp("/workout", false, { plan: { dailyWorkoutLocked: true } });
    await vi.waitFor(() => expect(document.querySelector(".workout-day-complete-card")).toBeTruthy());
    expect(location.pathname).toBe("/workout");
    expect(document.querySelector("#workout-check-in-action, #build-workout-btn")).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it("keeps the plan and disables generation if attendance expires while building", async () => {
    const { document, location, post } = openApp("/workout", true, { expired: true });
    await vi.waitFor(() => expect(document.querySelector("#build-workout-btn:enabled")).toBeTruthy());
    document.querySelector<HTMLInputElement>("#workout-duration-minutes")!.value = "45";
    document.getElementById("build-workout-btn")!.click();
    document.querySelector<HTMLButtonElement>("[data-skip]")!.click();
    await vi.waitFor(() => expect(document.getElementById("workout-check-in-action")).toBeTruthy());
    expect(location.pathname).toBe("/workout");
    expect(document.querySelector(".workout-plan-card")).toBeTruthy();
    expect(document.querySelector("#build-workout-btn:disabled")).toBeTruthy();
    document.getElementById("build-workout-btn")!.click();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("shows existing exercises without starting a timer or granting session actions", async () => {
    const { document, location, post } = openApp("/workout", false, { workout: session });
    await vi.waitFor(() => expect(document.getElementById("workout-check-in-action")).toBeTruthy());
    expect(location.pathname).toBe("/workout");
    expect(document.querySelector(".workout-exercise-list")?.textContent).toContain("Bench press");
    expect(document.querySelector("#workout-countdown, #log-workout-set, #complete-workout-btn, #change-workout-duration")).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it("does not allow a legacy rebuild before check-in", async () => {
    const { document, post } = openApp("/workout", false, {
      workout: { ...session, needsRegeneration: true, canRegenerate: true },
    });
    await vi.waitFor(() => expect(document.getElementById("workout-check-in-action")).toBeTruthy());
    expect(document.querySelector("#refresh-plan-workout:disabled")).toBeTruthy();
    document.getElementById("refresh-plan-workout")!.click();
    expect(post).not.toHaveBeenCalled();
  });

  it("keeps previously generated exercises visible when a duration change requires a new check-in", async () => {
    const { document, location } = openApp("/workout", true, { workout: session, expired: true });
    await vi.waitFor(() => expect(document.getElementById("change-workout-duration")).toBeTruthy());
    document.querySelector<HTMLInputElement>("#active-workout-duration")!.value = "30";
    document.getElementById("change-workout-duration")!.click();
    document.querySelector<HTMLButtonElement>("[data-skip]")!.click();
    await vi.waitFor(() => expect(document.getElementById("workout-check-in-action")).toBeTruthy());
    expect(location.pathname).toBe("/workout");
    expect(document.querySelector(".workout-exercise-list")?.textContent).toContain("Bench press");
    expect(document.querySelector("#change-workout-duration, #complete-workout-btn")).toBeNull();
  });

  it("shows the plan while attendance is pending and offers a retry on failure", async () => {
    const { document, location, get, post } = openApp("/friends", true);
    await vi.waitFor(() => expect(document.querySelector("#screen-friends.active")).toBeTruthy());
    let rejectCheck!: (reason: Error) => void;
    get.mockReturnValueOnce(new Promise((_, reject) => { rejectCheck = reject; }));
    document.querySelector<HTMLButtonElement>('[data-tab="workout"]')!.click();
    await vi.waitFor(() => expect(document.querySelector("#build-workout-btn:disabled")).toBeTruthy());
    expect(document.querySelector(".workout-plan-card")).toBeTruthy();
    expect(location.pathname).toBe("/workout");
    rejectCheck(new Error("Offline"));
    await vi.waitFor(() => expect(document.getElementById("workout-check-in-action")?.textContent).toContain("Retry"));
    expect(document.querySelector("#build-workout-btn:disabled")).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    document.getElementById("workout-check-in-action")!.click();
    await vi.waitFor(() => expect(document.querySelector("#build-workout-btn:enabled")).toBeTruthy());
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
