import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";

it("packages the guided setup before the authenticated app and keeps profile markup off the homepage", () => {
  const root = resolve(__dirname, "../../..");
  const work = mkdtempSync(join(tmpdir(), "fachs-frontend-"));
  const build = "scripts/inject-frontend-api-url.cjs";
  try {
    mkdirSync(join(work, "scripts"));
    copyFileSync(join(root, build), join(work, build));
    cpSync(join(root, "frontend"), join(work, "frontend"), { recursive: true });
    execFileSync(process.execPath, [build], {
      cwd: work,
      env: { NODE_ENV: "test", PUBLIC_SITE_URL: "https://fachs.fit", API_BASE_URL: "https://api.example.com" },
    });
    const read = (name: string) => readFileSync(join(work, "frontend", name), "utf8");
    const home = read("index.html");
    const loader = read("landing-bootstrap.js");
    const shell = home.match(/app-shell-[a-f0-9]+\.js/)?.[0];
    expect(home).not.toContain("profile-deck");
    expect(home).toContain("personalize.css");
    expect(shell).toBeDefined();
    expect(read(shell!)).toContain("profile-deck");
    expect(loader).toContain("personalize.js");
    expect(loader.indexOf("personalize.js")).toBeLessThan(loader.indexOf("/app.js"));
    expect(loader).toContain("food-tracker.js");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
