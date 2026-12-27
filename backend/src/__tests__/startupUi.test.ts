import { readFileSync } from "node:fs";
import path from "node:path";
import { Script } from "node:vm";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

const read = (name: string) => readFileSync(path.resolve(__dirname, "../../../frontend", name), "utf8");
const html = read("index.html");
let dom: JSDOM;
afterEach(() => dom.window.close());

function open(route: string, authenticated = false) {
  dom = new JSDOM(html, { url: "https://fachs.fit" + route, runScripts: "outside-only", pretendToBeVisual: true });
  const get = vi.fn(async (url: string) => {
    if (url === "/auth/me") return { authenticated, user: { profileComplete: true, id: "test" } };
    if (url === "/user/profile") return { nutritionTargets: { proteinG: 90 } };
    if (url === "/gym/history") return [];
    return {};
  });
  Object.assign(dom.window, { Api: { get, clearTokens: vi.fn() } });
  const load = (name: string) => new Script(read(name)).runInContext(dom.getInternalVMContext());
  return { document: dom.window.document, get, load };
}

it("connects the visible account and profile field names to their inputs and selects", () => {
  const { document } = open("/register");
  const fields = document.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
    ".auth-wrap .field input, #screen-onboarding .field input, #screen-onboarding .field select",
  );
  expect(fields.length).toBeGreaterThan(0);
  for (const field of fields) {
    const label = field.closest(".field")!.querySelector("label");
    expect(label?.control, field.id).toBe(field);
    expect(label?.textContent?.trim(), field.id).toBeTruthy();
  }
});

it.each(["/login", "/register"])("keeps a guest on %s with no profile or map requests", async route => {
  const { document, get, load } = open(route);
  load("app.js");
  load("food-tracker.js");
  await vi.waitFor(() => expect(document.querySelector("#screen-auth.active")).toBeTruthy());
  expect(dom.window.location.pathname).toBe(route);
  expect(document.getElementById("auth-name")!.hidden).toBe(route === "/login");
  expect(document.getElementById("auth-submit")!.textContent).toBe(route === "/login" ? "Log in" : "Sign up");
  expect(get.mock.calls).toEqual([["/auth/me"]]);
  expect(document.querySelector('[src*="leaflet"],[href*="leaflet"]')).toBeNull();
});

it("loads nutrition data on first Diet entry and reuses it on return", async () => {
  const { document, get, load } = open("/gym", true);
  load("app.js");
  load("food-tracker.js");
  await vi.waitFor(() => expect(document.querySelector("#screen-gym.active")).toBeTruthy());
  expect(get).not.toHaveBeenCalledWith("/user/profile");
  const click = (tab: string) => document.querySelector<HTMLButtonElement>('[data-tab="' + tab + '"]')!.click();
  click("diet");
  await vi.waitFor(() => expect(get).toHaveBeenCalledWith(expect.stringContaining("/nutrition/logs?")));
  click("gym");
  click("diet");
  expect(get.mock.calls.filter(([url]) => url === "/user/profile")).toHaveLength(1);
});

it("waits until the visitor reaches the pricing form and stops polling when it leaves view", () => {
  const { document, get, load } = open("/");
  let notify!: (entries: { isIntersecting: boolean }[]) => void;
  const observe = vi.fn();
  dom.window.IntersectionObserver = class {
    constructor(callback: typeof notify) { notify = callback; }
    observe = observe;
  };
  const form = document.getElementById("price-guess-form")!;
  Object.defineProperty(form, "getClientRects", { value: () => [{}] });
  const stop = vi.spyOn(dom.window, "clearInterval");
  load("pricing-guesses.js");
  expect(observe).toHaveBeenCalledWith(form);
  expect(get).not.toHaveBeenCalled();
  notify([{ isIntersecting: true }]);
  notify([{ isIntersecting: true }]);
  expect(get).toHaveBeenCalledTimes(1);
  notify([{ isIntersecting: false }]);
  expect(stop).toHaveBeenCalledWith(expect.any(Number));
});
