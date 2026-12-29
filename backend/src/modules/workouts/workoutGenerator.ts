import { trainingPlan, allowsMovement, allowsEquipment, rankMovement, tunePrescription, type TrainingPlan } from "./personalization";
import { createHash } from "node:crypto";
import type { DatabaseLike } from "../../db/types";
import { canonicalMuscleKey } from "./muscleTaxonomy";
import { adjustPrescription, loadRecovery, recoveryAdvice, selectRecoveryCandidates, type RecoveryAdvice } from "./adaptiveRecovery";
import { exerciseFamilyKey, getAiExerciseFallback, type ExerciseFallbackEquipment, type RecommendedExercise } from "./exerciseAiFallback";
import { exerciseRecommendationService } from "./exerciseRecommendation";

function normalizeExerciseValue(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("en-US").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

export interface GeneratedExercise {
  exerciseId: string;
  exerciseName: string;
  primaryMuscle: string;
  instructions: string;
  sets: number;
  repRangeLow: number;
  repRangeHigh: number;
  suggestedWeightKg: number | null;
  recovery?: RecoveryAdvice;
  wasSubstituted: boolean;
  originalExerciseName?: string;
  equipmentRequired: string[]; // equipment names required for this exercise
  requiresEquipment: boolean; // true if exercise needs gym equipment, false for bodyweight
  muscle: string;
  machine: string;
}

export type EquipmentMode = "USER_EQUIPMENT" | "SCANNED" | "FULL_GYM";

function exerciseCountForDuration(minutes: number): number {
  if (minutes <= 30) return 2;
  if (minutes <= 45) return 2;
  if (minutes <= 70) return 3;
  if (minutes <= 110) return 4;
  if (minutes <= 180) return 5;
  return 6;
}

const FOCUS_TO_MUSCLES: Record<string, string[]> = {
  Push: ["chest", "shoulders", "triceps"],
  Pull: ["back", "biceps"],
  Chest: ["chest"],
  Back: ["back"],
  Biceps: ["biceps"],
  Triceps: ["triceps"],
  Shoulders: ["shoulders"],
  "Legs + Shoulders": ["quads", "hamstrings", "glutes", "calves", "shoulders"],
  "Chest + Triceps": ["chest", "triceps"],
  "Back + Biceps": ["back", "biceps"],
  Legs: ["quads", "hamstrings", "glutes", "calves"],
  "Shoulders + Core": ["shoulders", "core"],
  "Full Body": ["chest", "back", "quads", "hamstrings", "glutes", "shoulders", "core"],
  "Upper Body": ["chest", "back", "shoulders", "biceps", "triceps"],
  "Lower Body": ["quads", "hamstrings", "glutes", "calves"],
  "Full Body A": ["chest", "back", "quads", "hamstrings", "glutes", "shoulders", "core"],
  "Full Body B": ["chest", "back", "quads", "hamstrings", "glutes", "shoulders", "core"],
  "Full Body C": ["chest", "back", "quads", "hamstrings", "glutes", "shoulders", "core"],
};
export function musclesForFocus(focus: string): string[] {
  const configuredTargets = FOCUS_TO_MUSCLES[focus];
  if (!configuredTargets) {
    throw new Error(`Unsupported workout focus "${focus}". Refusing to silently generate a Full Body workout for an unknown split.`);
  }
  return configuredTargets.map(canonicalMuscleKey);
}

/**
 * Equipment and recovery may reorder exercises inside a unit, but they must
 * never replace the plan's target muscles with a different workout.
 */
export function resolveMusclesForLockedUnit(
  unitMuscles: string[],
  recentlyTrainedMuscles: Iterable<string>
): string[] {
  const recent = new Set(recentlyTrainedMuscles);
  const fresh = unitMuscles.filter((muscle) => !recent.has(muscle));
  const recovering = unitMuscles.filter((muscle) => recent.has(muscle));
  if (fresh.length === 0) return [...unitMuscles];
  return [...fresh, ...recovering];
}

export function pickFocusForDay(dayIndex: number, daysPerWeek: number): string {
  const rotation = ["Chest + Triceps", "Back + Biceps", "Legs", "Shoulders + Core", "Full Body"];
  return rotation[dayIndex % Math.min(rotation.length, Math.max(daysPerWeek, 1))];
}

async function getAvailableEquipmentIds(database: DatabaseLike, userId: string): Promise<Set<string>> {
  const rows = await database.all<{ equipmentId: string }>(
    `SELECT equipmentId FROM UserEquipment WHERE userId = ?`,
    userId
  );
  return new Set(rows.map((r) => r.equipmentId));
}



async function getFallbackEquipment(
  database: DatabaseLike,
  equipmentMode: EquipmentMode,
  availableEquipmentIds: Set<string>,
): Promise<ExerciseFallbackEquipment[]> {
  if (equipmentMode !== "FULL_GYM" && availableEquipmentIds.size === 0) {
    return [{ name: "Bodyweight", aliases: [] }];
  }
  const rows = await database.all<{ name: string; alias: string | null }>(
    `SELECT e.name, ea.alias FROM Equipment e LEFT JOIN EquipmentAlias ea ON ea.equipmentId=e.id
     WHERE e.name != 'No Equipment'${equipmentMode === "FULL_GYM" ? "" : ` AND e.id IN (${[...availableEquipmentIds].map(() => "?").join(",")})`}`,
    ...(equipmentMode === "FULL_GYM" ? [] : [...availableEquipmentIds]),
  );
  const byName = new Map<string, ExerciseFallbackEquipment>();
  for (const row of rows) {
    const key = normalizeExerciseValue(row.name);
    const option = byName.get(key) ?? { name: row.name, aliases: [] };
    if (row.alias && !option.aliases.includes(row.alias)) option.aliases.push(row.alias);
    byName.set(key, option);
  }
  // Bodyweight is always compatible with a user's equipment snapshot.
  if (!byName.has("bodyweight")) byName.set("bodyweight", { name: "Bodyweight", aliases: [] });
  return [...byName.values()];
}

function stableAiId(prefix: string, value: string): string {
  return `${prefix}-${createHash("sha256").update(normalizeExerciseValue(value)).digest("hex").slice(0, 32)}`;
}

/** Persist only the selected AI-generated exercises into the existing Exercise relation so
 * WorkoutExercise and workout history keep their current foreign-key model. */
export async function ensureExerciseRows(
  database: DatabaseLike,
  selected: RecommendedExercise[]
): Promise<Map<number, { id: string; sets: number; repRangeLow: number; repRangeHigh: number }>> {
  const existingRows = await database.all<{
    id: string;
    name: string;
    defaultSets: number;
    repRangeLow: number;
    repRangeHigh: number;
  }>(`SELECT id,name,defaultSets,repRangeLow,repRangeHigh FROM Exercise`);
  const byNormalizedName = new Map(existingRows.map((row) => [normalizeExerciseValue(row.name), row]));
  const equipmentRows = await database.all<{ id: string; name: string }>(`SELECT id,name FROM Equipment`);
  const aliasRows = await database.all<{ equipmentId: string; alias: string }>(`SELECT equipmentId,alias FROM EquipmentAlias ORDER BY alias,equipmentId`);
  const equipmentIdByAlias = new Map<string, string>();
  for (const row of equipmentRows) equipmentIdByAlias.set(normalizeExerciseValue(row.name), row.id);
  for (const row of aliasRows) {
    const key = normalizeExerciseValue(row.alias);
    if (!equipmentIdByAlias.has(key)) equipmentIdByAlias.set(key, row.equipmentId);
  }

  const ids = new Map<number, { id: string; sets: number; repRangeLow: number; repRangeHigh: number }>();
  const createdAt = new Date().toISOString();
  for (const exercise of selected) {
    const nameKey = normalizeExerciseValue(exercise.exercise);
    let exerciseRecord = byNormalizedName.get(nameKey);
    const machineKey = normalizeExerciseValue(exercise.machine);
    let equipmentId = equipmentIdByAlias.get(machineKey);
    if (!equipmentId) {
      const existingMachine = equipmentRows.find((row) => normalizeExerciseValue(row.name) === machineKey);
      equipmentId = existingMachine?.id ?? stableAiId("ai-equipment", exercise.machine);
      if (!existingMachine) {
        await database.run(
          `INSERT INTO Equipment (id,name,normalizedName,category,isCustom) VALUES (?,?,?, 'ai-generated', 0) ON CONFLICT(name) DO NOTHING`,
          equipmentId, exercise.machine, machineKey
        );
        const persistedMachine = await database.get<{ id: string }>(`SELECT id FROM Equipment WHERE lower(name)=lower(?)`, exercise.machine);
        if (!persistedMachine) throw new Error(`Could not persist AI equipment value "${exercise.machine}".`);
        equipmentId = persistedMachine.id;
        equipmentRows.push({ id: equipmentId, name: exercise.machine });
      }
      equipmentIdByAlias.set(machineKey, equipmentId);
    }

    if (!exerciseRecord) {
      // Secondary muscles remain exercise anatomy metadata only. They are
      // persisted separately and never used to allocate workout exercise slots.
      const categories = exercise.secondaryMuscles ?? [];
      const exerciseId = stableAiId("ai-exercise", exercise.exercise);
      await database.run(
        `INSERT INTO Exercise (id,name,primaryMuscle,secondaryMuscles,movementPattern,difficulty,defaultSets,repRangeLow,repRangeHigh,instructions,requiresEquipment,createdAt)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(name) DO NOTHING`,
        exerciseId, exercise.exercise, exercise.primaryMuscle,
        categories.filter((muscle) => normalizeExerciseValue(muscle) !== normalizeExerciseValue(exercise.primaryMuscle)).join(","),
        "ai_generated", "beginner", exercise.sets ?? 3, exercise.repRangeLow ?? 8, exercise.repRangeHigh ?? 12, exercise.instructions ?? "", normalizeExerciseValue(exercise.machine) === "bodyweight" ? 0 : 1, createdAt
      );
      const persistedExercise = await database.get<{ id: string }>(`SELECT id FROM Exercise WHERE lower(name)=lower(?)`, exercise.exercise);
      if (!persistedExercise) throw new Error(`Could not persist AI exercise value "${exercise.exercise}".`);
      exerciseRecord = {
        id: persistedExercise.id,
        name: exercise.exercise,
        defaultSets: 3,
        repRangeLow: 8,
        repRangeHigh: 12,
      };
      byNormalizedName.set(nameKey, exerciseRecord);
    }

    await database.run(
      `INSERT INTO ExerciseEquipment (id,exerciseId,equipmentId) VALUES (?,?,?) ON CONFLICT(exerciseId,equipmentId) DO NOTHING`,
      stableAiId("ai-exercise-equipment", `${exercise.exercise}|${exercise.machine}`), exerciseRecord.id, equipmentId
    );
    ids.set(exercise.sourceIndex, {
      id: exerciseRecord.id,
      sets: exerciseRecord.defaultSets || 3,
      repRangeLow: exerciseRecord.repRangeLow || 8,
      repRangeHigh: exerciseRecord.repRangeHigh || 12,
    });
  }
  return ids;
}

/**
 * Conservative progressive overload: look at the most recent completed sets
 * for this exercise. If the user hit the top of their rep range across all
 * sets last time, suggest a small weight increase (~5%, rounded to the
 * nearest 2.5kg plate). Otherwise repeat the same weight.
 */
export async function suggestNextWeight(
  database: DatabaseLike,
  userId: string,
  exerciseId: string,
  targetCeiling?: number,
): Promise<number | null> {
  const history = await database.all<{ weightKg: number | null; reps: number | null }>(
    `SELECT weightKg, reps FROM WorkoutHistory WHERE userId = ? AND exerciseId = ? ORDER BY recordedAt DESC LIMIT 5`,
    userId,
    exerciseId
  );
  if (history.length === 0) return null;

  const lastWeight = history[0].weightKg;
  if (lastWeight == null) return null;

  const exercise = await database.get<{ repRangeHigh: number }>(
    `SELECT repRangeHigh FROM Exercise WHERE id = ?`,
    exerciseId
  );
  const repCeiling = targetCeiling ?? exercise?.repRangeHigh ?? 12;
  const hitCeiling = history.every((h) => (h.reps ?? 0) >= repCeiling);

  if (hitCeiling) {
    const raw = lastWeight * 1.05;
    return Math.round(raw / 2.5) * 2.5;
  }
  return lastWeight;
}

/**
 * Generates a workout for a user: pulls exercises matching the day's target
 * muscles, resolves each against the user's available equipment (swapping
 * or dropping as needed), and applies conservative progressive overload
 * based on the user's most recent logged performance for that exercise.
 */
export async function generateWorkout(
  database: DatabaseLike,
  userId: string,
  focus: string,
  durationMin: number,
  options?: { plan?: TrainingPlan; lockToMuscles?: string[]; equipmentMode?: EquipmentMode; scannedEquipmentIds?: string[]; userEquipmentIds?: string[]; excludedExerciseNames?: string[]; excludedExerciseFamilyKeys?: string[]; selectionSeed?: string }
): Promise<{ focus: string; exercises: GeneratedExercise[]; requestedExerciseCount: number; availableExerciseCount: number; limitedByDataset: boolean }> {
  const unitMuscles = options?.lockToMuscles?.length ? options.lockToMuscles : musclesForFocus(focus);
  const equipmentMode = options?.equipmentMode ?? "USER_EQUIPMENT";

  let availableEquipmentIds: Set<string>;
  if (equipmentMode === "FULL_GYM") {
    availableEquipmentIds = new Set();
  } else if (equipmentMode === "SCANNED") {
    availableEquipmentIds = new Set(options?.scannedEquipmentIds ?? []);
  } else {
    availableEquipmentIds = new Set(options?.userEquipmentIds ?? await getAvailableEquipmentIds(database, userId));
  }


  const requestedCount = exerciseCountForDuration(durationMin);
  const plan = options?.plan ?? trainingPlan({});
  const empty = { focus, exercises: [], requestedExerciseCount: requestedCount, availableExerciseCount: 0, limitedByDataset: true };
  if (plan.avoid.has("hold")) return empty;
  const preferHistory = ["new", "familiar"].includes(plan.choices?.variety ?? "");
  const history = preferHistory ? await database.all<{ name: string }>(
    `SELECT e.name FROM WorkoutHistory h JOIN Exercise e ON e.id=h.exerciseId WHERE h.userId=? ORDER BY h.recordedAt DESC LIMIT 100`, userId) : [];
  const recent = new Set(history.map(r => normalizeExerciseValue(r.name)));
  const rank = (row: Parameters<typeof rankMovement>[1]) => rankMovement(plan, row, recent);
  const recoverySnapshot = await loadRecovery(database, userId);
  const hasRecoveryData = Object.values(recoverySnapshot).some(m => m.readiness !== null);
  const candidateCount = requestedCount + (hasRecoveryData || plan.choices ? 2 : 0);
  const fallbackEquipment = await getFallbackEquipment(database, equipmentMode, availableEquipmentIds);
  const allowedEquipment = fallbackEquipment.filter(eq => allowsEquipment(plan, eq.name));
  // Keep sensitive constraints local. For protected areas and clinician limits,
  // select catalogued movements with known anatomy instead of model guesses.
  const useCatalogue = plan.choices?.protect.length || plan.choices?.restrictions.length;
  const aiExercises = useCatalogue ? [] : await getAiExerciseFallback({
    targetMuscles: unitMuscles,
    sessionDurationMinutes: durationMin,
    count: candidateCount,
    equipment: allowedEquipment,
    excludedExerciseNames: options?.excludedExerciseNames,
    excludedFamilyKeys: options?.excludedExerciseFamilyKeys,
  });

  // Keep every valid AI-generated exercise. The bundled catalogue is only
  // consulted later for the exact number of slots the model could not fill.
  // Deduplicate AI output first, then fill any missing slots from the trusted
  // catalogue. Duplicate model suggestions must never make a valid workout fail.
  const seenMovementFamilies = new Set<string>();
  const seenExerciseNames = new Set<string>();
  let selectedExercises = aiExercises.filter((exercise) => {
    if (!allowsMovement(plan, exercise)) return false;
    const nameKey = normalizeExerciseValue(exercise.exercise);
    const familyKey = normalizeExerciseValue(exerciseFamilyKey(exercise.exercise));
    if (!nameKey || !familyKey || seenExerciseNames.has(nameKey) || seenMovementFamilies.has(familyKey)) return false;
    seenExerciseNames.add(nameKey);
    seenMovementFamilies.add(familyKey);
    return true;
  });

  const poolSize = preferHistory && recent.size ? candidateCount + requestedCount : requestedCount;
  if (selectedExercises.length < poolSize) {
    const missingCount = poolSize - selectedExercises.length;
    console.warn(
      `[workouts] AI supplied ${selectedExercises.length}/${requestedCount} unique movement patterns; filling ${missingCount} slot(s) from the trusted catalogue.`
    );
    const catalogue = exerciseRecommendationService.getRecommendedExercises({
      targetMuscles: unitMuscles,
      sessionDurationMinutes: durationMin,
      requestedCount: missingCount,
      allow: row => allowsMovement(plan, row), rank,
      equipmentMode,
      availableEquipment: fallbackEquipment.flatMap((item) => [item.name, ...item.aliases]),
      excludedExerciseNames: [
        ...(options?.excludedExerciseNames ?? []),
        ...selectedExercises.map((exercise) => exercise.exercise),
      ],
      excludedExerciseFamilyKeys: [
        ...(options?.excludedExerciseFamilyKeys ?? []),
        ...selectedExercises.map((exercise) => exerciseFamilyKey(exercise.exercise)),
      ],
      selectionSeed: options?.selectionSeed,
    });

    for (const exercise of catalogue.exercises) {
      const nameKey = normalizeExerciseValue(exercise.exercise);
      const familyKey = normalizeExerciseValue(exerciseFamilyKey(exercise.exercise));
      if (!nameKey || !familyKey || seenExerciseNames.has(nameKey) || seenMovementFamilies.has(familyKey)) continue;
      seenExerciseNames.add(nameKey);
      seenMovementFamilies.add(familyKey);
      selectedExercises.push({
        sourceIndex: exercise.sourceIndex,
        exercise: exercise.exercise,
        machine: exercise.machine,
        muscle: exercise.primaryMuscle,
        primaryMuscle: exercise.primaryMuscle,
        muscleCategories: exercise.muscleCategories,
        timeTakenOneSet: exercise.timeTakenOneSet || "25-45 sec",
        targetedMuscle: exercise.targetedMuscle || exercise.primaryMuscle,
        targetedMuscles: exercise.targetedMuscles.length ? exercise.targetedMuscles : [exercise.primaryMuscle],
        instructions: "Use controlled form and a comfortable range of motion. Stop if you feel pain.",
        sets: 3,
        repRangeLow: 8,
        repRangeHigh: 12,
      });
      if (selectedExercises.length >= poolSize) break;
    }
  }

  const knownAnatomy = hasRecoveryData || plan.choices?.protect.length ? await database.all<{ name: string; secondaryMuscles: string | null }>(`SELECT name, secondaryMuscles FROM Exercise`) : [];
  const secondaryByName = new Map(knownAnatomy.map(row => [normalizeExerciseValue(row.name), row.secondaryMuscles]));
  selectedExercises = selectedExercises.map(exercise => ({ ...exercise,
    secondaryMuscles: secondaryByName.has(normalizeExerciseValue(exercise.exercise))
      ? (secondaryByName.get(normalizeExerciseValue(exercise.exercise)) ?? "").split(",").map(s => s.trim()).filter(Boolean)
      : exercise.secondaryMuscles,
  }));
  // Retain muscle coverage when ranking, then let recovery choose within each group.
  const eligible = selectedExercises.filter(row => allowsMovement(plan, row));
  const pool = [...eligible].sort((a, b) => rank(b) - rank(a));
  const ordered: RecommendedExercise[] = [];
  for (const row of eligible) {
    const index = pool.findIndex(candidate => normalizeExerciseValue(candidate.primaryMuscle) === normalizeExerciseValue(row.primaryMuscle));
    if (index >= 0) ordered.push(...pool.splice(index, 1));
  }
  selectedExercises = selectRecoveryCandidates(ordered, requestedCount, recoverySnapshot);
  if (!selectedExercises.length) return empty;
  const exerciseIds = await ensureExerciseRows(database, selectedExercises);
  const generated = await Promise.all(selectedExercises.map(async (exercise): Promise<GeneratedExercise> => {
    const exerciseRecord = exerciseIds.get(exercise.sourceIndex);
    if (!exerciseRecord) throw new Error(`No database exercise record was created for AI exercise ${exercise.exercise}.`);
    const knownSecondary = secondaryByName.get(normalizeExerciseValue(exercise.exercise));
    const recovery = recoveryAdvice(recoverySnapshot, exercise.primaryMuscle, secondaryByName.has(normalizeExerciseValue(exercise.exercise)) ? (knownSecondary ?? "").split(",").map(s => s.trim()).filter(Boolean) : exercise.secondaryMuscles);
    const tuned = tunePrescription(plan, {
      sets: exercise.sets ?? exerciseRecord.sets,
      repRangeLow: exercise.repRangeLow ?? exerciseRecord.repRangeLow,
      repRangeHigh: exercise.repRangeHigh ?? exerciseRecord.repRangeHigh,
      suggestedWeightKg: null,
    });
    const prescription = adjustPrescription({
      ...tuned,
      suggestedWeightKg: plan.easy || plan.beginner ? null :
        await suggestNextWeight(database, userId, exerciseRecord.id, tuned.repRangeHigh),
    }, recovery);
    return {
      exerciseId: exerciseRecord.id,
      exerciseName: exercise.exercise,
      primaryMuscle: exercise.primaryMuscle,
      instructions: exercise.instructions ?? "",
      ...prescription,
      recovery,
      wasSubstituted: false,
      equipmentRequired: [exercise.machine],
      requiresEquipment: normalizeExerciseValue(exercise.machine) !== "bodyweight",
      muscle: exercise.muscle,
      machine: exercise.machine,
    };
  }));

  return {
    focus,
    exercises: generated,
    requestedExerciseCount: requestedCount,
    availableExerciseCount: selectedExercises.length,
    limitedByDataset: selectedExercises.length < requestedCount,
  };
}
