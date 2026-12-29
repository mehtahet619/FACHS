import fs from "node:fs";
import path from "node:path";
import { JSDOM } from "jsdom";
import { expect, test, vi } from "vitest";

const read = (file: string) => fs.readFileSync(path.join(__dirname, "../../../frontend", file), "utf8");

test("only a successful finish can start an opted-in nearby search, scoped to this user", async () => {
  const dom = new JSDOM(read("index.html"), { url: "https://fachs.fit/workout", runScripts: "dangerously", pretendToBeVisual: true });
  const w: any = dom.window;
  const $ = (id: string) => w.document.getElementById(id)!;
  const coords = { latitude: 21.7, longitude: 73 };
  const gps = vi.fn((success: (point: { coords: typeof coords }) => void) => success({ coords }));
  Object.defineProperty(w.navigator, "geolocation", { value: { getCurrentPosition: gps } });
  let done = false, rejectFinish = false;
  const meals = vi.fn((_body: unknown) => ({ postWorkout: true, radiusKm: 3, dietaryPref: "vegan", recommendations: [
    { dishName: "Tofu bowl", restaurantName: "Cafe", distanceKm: 1.2 },
    { dishName: "Out of range", restaurantName: "Other", distanceKm: 4 },
  ] }));
  let preferences = {};
  const storeFood = vi.fn((url: string, body: object) => {
    preferences = body;
    return preferences;
  });
  w.Api = {
    put: storeFood,
    get: async (url: string) => {
      if (url === "/auth/me") return { authenticated: true, user: { id: "first", profileComplete: true } };
      if (url === "/user/profile") return preferences;
      if (url === "/gym/today") return { checkedIn: true };
      if (url === "/workouts/plan") return { dailyWorkoutLocked: done };
      if (url === "/workouts/today") return done ? null : { id: "w", durationMin: 45, status: "pending", exercises: [] };
      return {};
    },
    post: async (url: string, body: unknown) => {
      if (url === "/workouts/w/complete") {
        if (rejectFinish) throw new Error("Test failed save");
        done = true;
        return { status: "completed" };
      }
      if (url === "/food/healthy-nearby") return meals(body);
      return {};
    },
  };
  try {
    for (const file of ["personalize.js", "app.js", "food-tracker.js"]) {
      const script = w.document.createElement("script");
      script.textContent = read(file);
      w.document.body.append(script);
    }
    await vi.waitFor(() => expect($("complete-workout-btn")).toBeTruthy());
    $("complete-workout-btn").click();
    await vi.waitFor(() => expect($("workout-content").textContent).toContain("Workout complete"));
    expect($("workout-meals")).toBeNull();
    expect(gps).not.toHaveBeenCalled();
    done = false;
    rejectFinish = true;
    $("meal-opt-in").click();
    await w.loadWorkout();
    $("complete-workout-btn").click();
    await vi.waitFor(() => expect($("workout-content").textContent).toContain("Test failed save"));
    expect(gps).not.toHaveBeenCalled();
    expect(meals).not.toHaveBeenCalled();
    rejectFinish = false;
    $("complete-workout-btn").click();
    await vi.waitFor(() => expect($("ob-allergies")).toBeTruthy());
    expect(gps).not.toHaveBeenCalled();
    w.document.querySelector('input[name=diet][value=vegan]').click();
    w.document.querySelector('input[name=meals][value="3"]').click();
    $("ob-allergies").value = " peanuts, soy ";
    w.document.querySelector("dialog .fp-primary").click();
    await vi.waitFor(() => expect($("meal-list")?.textContent).toContain("Tofu bowl"));
    expect(storeFood).toHaveBeenCalledWith("/user/food-preferences", {dietaryPref:"vegan",meals:3,allergies:["peanuts","soy"]});
    expect($("meal-list").textContent).not.toContain("Out of range");
    expect(meals).toHaveBeenCalledWith({ ...coords, radiusKm: 3, postWorkout: true });
    await w.loadWorkout();
    expect(gps).toHaveBeenCalledTimes(1);
    expect(meals).toHaveBeenCalledTimes(1);
    w.navigator.geolocation.getCurrentPosition = (_ok: unknown, deny: (reason: { code: number }) => void) => deny({ code: 1 });
    $("meal-gps").click();
    await vi.waitFor(() => expect($("meal-place").hidden).toBe(false));
    expect(meals).toHaveBeenCalledTimes(1);
    w.AbortSignal = AbortSignal;
    w.fetch = async () => ({ ok: true, json: async () => [{ lat: "21.6", lon: "72.9", display_name: "New area" }] });
    $("meal-query").value = "New area";
    $("meal-place").querySelector("button").click();
    await vi.waitFor(() => expect($("meal-status").textContent).toContain("New area"));
    expect(meals).toHaveBeenLastCalledWith({ latitude: 21.6, longitude: 72.9, radiusKm: 3, postWorkout: true });
    let grant = () => {};
    w.navigator.geolocation.getCurrentPosition = (ok: (value: { coords: typeof coords }) => void) => {
      grant = () => ok({ coords });
    };
    $("meal-gps").click();
    $("meal-off").click();
    grant();
    await Promise.resolve();
    expect(meals).toHaveBeenCalledTimes(2);
    expect(storeFood).toHaveBeenCalledTimes(1);
    expect($("ob-allergies")).toBeNull();
    expect($("workout-meals")).toBeNull();
    $("meal-opt-in").click();
    w.AuthState.authenticated({ id: "second", profileComplete: true });
    await w.loadWorkout();
    expect($("workout-meals")).toBeNull();
    expect($("meal-opt-in").checked).toBe(false);
  } finally { w.close(); }
});
