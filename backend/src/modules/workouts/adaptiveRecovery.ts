import type { DatabaseLike } from "../../db/types";
import { canonicalMuscleKey, primaryMuscleMatchesTarget } from "./muscleTaxonomy";

const GROUPS = ["chest", "back", "shoulders", "biceps", "triceps", "quads", "hamstrings", "glutes", "calves", "core"];
const HOUR = 3600000;
const HALF_LIFE_HOURS = 48;
export type RecoveryStatus = "unknown" | "ready" | "recovering" | "fatigued";
export interface RecoverySet {
  workoutExerciseId: string; setNumber: number; exerciseId: string;
  primaryMuscle: string; secondaryMuscles: string | null;
  weightKg: number | string | null; reps: number | string | null; createdAt: string | Date;
}
export interface RecoveryEstimate {
  muscle: string; readiness: number | null; status: RecoveryStatus;
  recordedSets: number; lastTrainedAt: string | null;
}
export type RecoverySnapshot = Record<string, RecoveryEstimate>;
export interface RecoveryAdvice {
  readiness: number | null; status: RecoveryStatus; recoveryNote: string;
}
export function groupKey(value: string): string {
  return GROUPS.find(g => primaryMuscleMatchesTarget(g, value)) ?? canonicalMuscleKey(value);
}
const secondaryKeys = (primary: string, secondary: string[]) => [...new Set(secondary.map(groupKey).filter(k => k && k !== primary))];
const numberOrNull = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value); return Number.isFinite(n) && n >= 0 ? n : null;
};
export function estimateRecovery(rows: RecoverySet[], now = new Date()): RecoverySnapshot {
  const at = now.getTime();
  const valid = rows.map(row => ({ row, time: new Date(row.createdAt).getTime(), reps: numberOrNull(row.reps), kg: numberOrNull(row.weightKg) }))
    .filter(s => Number.isFinite(s.time) && s.time <= at && at - s.time <= 168 * HOUR && s.reps !== null && s.reps > 0)
    .sort((a, b) => a.time - b.time);
  const unique = new Map<string, typeof valid[number]>();
  for (const s of valid) unique.set(s.row.workoutExerciseId + ":" + s.row.setNumber, s);
  const sets = [...unique.values()].sort((a,b) => a.time - b.time);
  const reference = new Map<string, number>();
  const loads = new Map<string, { fatigue: number; count: number; latest: number }>();
  for (const s of sets) {
    const previous = reference.get(s.row.exerciseId) ?? 0;
    const ratio = s.kg && previous > 0 ? Math.min(1.5, s.kg / previous) : 1;
    if (s.kg && s.kg > previous) reference.set(s.row.exerciseId, s.kg);
    // Relative logged load proxy, not a physiological measurement.
    const fatigue = Math.min(0.30, 0.12 * (Math.min(s.reps!, 30) / 10) * ratio) * Math.pow(0.5, (at - s.time) / HOUR / HALF_LIFE_HOURS);
    const primary = groupKey(s.row.primaryMuscle || "");
    const muscles = [primary, ...secondaryKeys(primary, (s.row.secondaryMuscles ?? "").split(","))].filter(Boolean);
    for (const muscle of muscles) {
      const entry = loads.get(muscle) ?? { fatigue: 0, count: 0, latest: 0 };
      entry.fatigue += fatigue * (muscle === primary ? 1 : 0.5);
      entry.count++; entry.latest = Math.max(entry.latest, s.time); loads.set(muscle, entry);
    }
  }
  const snapshot: RecoverySnapshot = Object.create(null);
  for (const muscle of [...new Set([...GROUPS, ...loads.keys()])]) {
    const entry = loads.get(muscle);
    const readiness = entry ? Math.round(Math.max(0.1, 1 - entry.fatigue) * 100) / 100 : null;
    snapshot[muscle] = { muscle, readiness, status: readiness === null ? "unknown" : readiness < 0.4 ? "fatigued" : readiness < 0.75 ? "recovering" : "ready", recordedSets: entry?.count ?? 0, lastTrainedAt: entry ? new Date(entry.latest).toISOString() : null };
  }
  return snapshot;
}
export async function loadRecovery(database: DatabaseLike, userId: string, now = new Date()): Promise<RecoverySnapshot> {
  // Use performed sets, never fabricate sets from workout completion.
  try {
    const rows = await database.all<RecoverySet>(`SELECT ws.workoutExerciseId, ws.setNumber, we.exerciseId, e.primaryMuscle, e.secondaryMuscles, ws.weightKg, ws.reps, ws.createdAt
      FROM WorkoutSet ws JOIN WorkoutExercise we ON we.id=ws.workoutExerciseId
      JOIN Workout w ON w.id=we.workoutId JOIN Exercise e ON e.id=we.exerciseId
      WHERE w.userId=? AND ws.completed=1 AND ws.createdAt>=? AND ws.createdAt<=?
      ORDER BY ws.createdAt ASC`, userId, new Date(now.getTime()-168*HOUR).toISOString(), now.toISOString());
    return estimateRecovery(rows, now);
  } catch {
    // Recovery is advisory; retain existing workout generation if unavailable.
    console.warn("[adaptive-recovery] Recent training history unavailable; using unknown readiness.");
    return estimateRecovery([], now);
  }
}
export function recoveryAdvice(snapshot: RecoverySnapshot, primary: string, secondary: string[] = []): RecoveryAdvice {
  const key = groupKey(primary);
  const values = [key, ...secondaryKeys(key, secondary)].map(k => snapshot[k]?.readiness).filter((v): v is number => typeof v === "number");
  const readiness = values.length ? Math.min(...values) : null;
  const status: RecoveryStatus = readiness === null ? "unknown" : readiness < 0.4 ? "fatigued" : readiness < 0.75 ? "recovering" : "ready";
  const recoveryNote = status === "unknown" ? "Not enough recent logged training to estimate recovery." : status === "fatigued" ? "Recent training load is high. Consider resting or using an easier session; do not train through pain." : status === "recovering" ? "Recent training load suggests a lighter session; adjust to how you feel." : "Recent logged load is lower. Use comfortable effort; this is only an estimate.";
  return { readiness, status, recoveryNote };
}
export function recoveryScore(advice: RecoveryAdvice): number { return advice.readiness ?? 0.75; }
export function adjustPrescription<T extends { sets: number; repRangeLow: number; repRangeHigh: number; suggestedWeightKg?: number | null }>(prescription: T, advice: RecoveryAdvice): T {
  if (advice.status !== "recovering" && advice.status !== "fatigued") return prescription;
  const scale = advice.status === "fatigued" ? 0.5 : 0.75;
  return { ...prescription, sets: Math.max(1, Math.floor(prescription.sets * scale)), repRangeHigh: Math.max(prescription.repRangeLow, Math.floor(prescription.repRangeHigh * (advice.status === "fatigued" ? 0.75 : 0.9))), ...(Object.prototype.hasOwnProperty.call(prescription, "suggestedWeightKg") ? { suggestedWeightKg: null } : {}) };
}
/** Preserve the originally selected plan groups when ranking alternatives. */
export function selectRecoveryCandidates<T extends { primaryMuscle: string; secondaryMuscles?: string[] }>(candidates: T[], count: number, snapshot: RecoverySnapshot): T[] {
  const base = candidates.slice(0, count);
  if (!Object.values(snapshot).some(v => v.readiness !== null)) return base;
  const available = [...candidates];
  return base.map(original => {
    const group = groupKey(original.primaryMuscle);
    const matches = available.filter(c => groupKey(c.primaryMuscle) === group);
    matches.sort((a,b) => recoveryScore(recoveryAdvice(snapshot,b.primaryMuscle,b.secondaryMuscles)) - recoveryScore(recoveryAdvice(snapshot,a.primaryMuscle,a.secondaryMuscles)));
    const chosen = matches[0] ?? original;
    available.splice(available.indexOf(chosen), 1);
    return chosen;
  });
}
