import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

const source = fs.readFileSync(path.resolve(__dirname, "../../../frontend/app.js"), "utf8");
const html = fs.readFileSync(path.resolve(__dirname, "../../../frontend/index.html"), "utf8");
const plan = { activePlan: { structureKey: "INDIVIDUAL", structureLabel: "Individual Muscle Split" }, cycleStatus: "IN_PROGRESS", units: [{key:"chest"}, {key:"back"}], completedUnits: [{key:"back"}], remainingWorkouts: [{key:"chest",label:"Chest",muscles:["chest"]}], nextWorkout: {key:"chest",label:"Chest",muscles:["chest"]} };
const workout = { focus: "Chest", exercises: [] };

function deferred() {
  let resolve!: (value: any) => void;
  let reject!: (reason: any) => void;
  const promise = new Promise<any>((yes,no) => { resolve = yes; reject = no; });
  return {promise, resolve, reject};
}

function harness() {
  const start = source.indexOf("let workoutViewRequest = 0;");
  const end = source.indexOf("function renderGeneratedWorkout(", start);
  const optionsStart = source.indexOf("function individualWorkoutOptions(");
  const optionsEnd = source.indexOf("const individualWorkoutSelections", optionsStart);
  const escapeStart = source.indexOf("function escapeWorkoutText(");
  const escapeEnd = source.indexOf("let youtubeIframeApiPromise", escapeStart);
  const calls: string[] = [];
  const requests: Record<string, ReturnType<typeof deferred>> = {};
  const nodes: Record<string, any> = {};
  const auth = { status:"AUTHENTICATED", generation:1 };
  const $ = (id: string) => nodes[id] ??= { innerHTML:"", textContent:"", classList:{contains:()=>true}, replaceChildren(){this.innerHTML="";}, addEventListener:vi.fn() };
  const api = {get(url: string) {calls.push(url); const d = deferred(); requests[url] = d; return d.promise;}};
  const rendered = vi.fn();
  const factory = new Function("Api","AuthState","$","renderWorkout", "renderGenerateWorkoutPrompt", "renderLegacyWorkoutRefresh", "renderWorkoutScanButton", "shouldShowWorkoutMissing", "renderWorkoutMissingNotice",
    "let workoutGymCheckedIn=false, profileSnapshot=null;\n" + source.slice(start,end) + source.slice(optionsStart,optionsEnd) + source.slice(escapeStart,escapeEnd) + "\nreturn {loadWorkout,resetWorkoutView,summarizeRecovery};");
  const view = factory(api,auth,$,rendered,rendered,rendered,()=>{},()=>true,()=>"attendance reminder");
  function settleCritical() {
    requests["/workouts/plan"].resolve(plan);
    requests["/workouts/today"].resolve(workout);
    requests["/gym/today"].resolve({checkedIn:true});
    requests["/user/profile"].resolve({});
  }
  return {view, calls, requests, nodes, auth, rendered, settleCritical};
}
const flush = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };

describe("client-rendered Workout", () => {
  it("mounts independent recovery and attendance panels", () => {
    expect(html).toContain('id="workout-recovery-area"');
    expect(html).toContain('id="workout-attendance-area"');
  });
  it("starts the core reads in parallel and does not wait for recovery or history", async () => {
    const h=harness();
    const loading=h.view.loadWorkout();
    expect(h.calls).toEqual(expect.arrayContaining(["/workouts/plan","/workouts/today","/gym/today","/user/profile","/workouts/history","/muscles/adaptive-status"]));
    expect(h.nodes["workout-content"].innerHTML).toContain("Syncing");
    h.settleCritical();
    await loading;
    expect(h.rendered).toHaveBeenCalledWith(workout,plan);
    h.requests["/muscles/adaptive-status"].resolve({readiness:[{muscle:"chest",readiness:.9},{muscle:"back",readiness:1}]});
    h.requests["/workouts/history"].resolve([]);
    await flush();
    expect(h.nodes["workout-recovery-area"].innerHTML).toContain("Suggested next muscle: Chest");
    expect(h.nodes["workout-recovery-area"].innerHTML).not.toContain("Suggested next muscle: Back");
    expect(h.nodes["workout-attendance-area"].innerHTML).toContain("attendance reminder");
    const revisit=h.view.loadWorkout();
    expect(h.nodes["workout-content"].innerHTML).toContain("1/2 cycle sessions completed");
    h.settleCritical(); await revisit;
    h.requests["/muscles/adaptive-status"].resolve({readiness:[]});
    h.requests["/workouts/history"].resolve([]);
  });
  it("does not fabricate readiness and marks a leg estimate partial", () => {
    const {view}=harness();
    expect(view.summarizeRecovery([],["chest"])).toEqual({readiness:null,complete:false});
    expect(view.summarizeRecovery([{muscle:"quads",readiness:.6}],["legs"])).toEqual({readiness:.6,complete:false});
  });
  it("ignores late responses after sign-out or session reset", async () => {
    const h=harness();
    const loading=h.view.loadWorkout();
    h.auth.generation++;
    h.view.resetWorkoutView();
    h.settleCritical();
    h.requests["/muscles/adaptive-status"].resolve({readiness:[{muscle:"chest",readiness:.9}]});
    h.requests["/workouts/history"].resolve([]);
    await loading; await flush();
    expect(h.rendered).not.toHaveBeenCalled();
    expect(h.nodes["workout-recovery-area"].innerHTML).not.toContain("90%");
  });
  it("keeps the retry UI when a slow plan arrives after a core request fails", async () => {
    const h=harness();
    const loading=h.view.loadWorkout();
    h.requests["/gym/today"].reject(new Error("Offline"));
    await loading;
    h.requests["/workouts/plan"].resolve(plan);
    h.requests["/workouts/today"].resolve(workout);
    h.requests["/user/profile"].resolve({});
    h.requests["/muscles/adaptive-status"].reject(new Error("Offline"));
    h.requests["/workouts/history"].reject(new Error("Offline"));
    await flush();
    expect(h.nodes["workout-content"].innerHTML).toContain("Try again");
    expect(h.nodes["workout-recovery-area"].innerHTML).toContain("temporarily unavailable");
  });
});
