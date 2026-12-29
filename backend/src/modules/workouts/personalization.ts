import { readPreferences, fitnessFromExperience, type Preferences, type SessionCheck } from "../user/preferences";
import { normalizeExerciseValue } from "./exerciseCsvRepository";

type Movement = {
  exercise: string; machine: string; muscle?: string; primaryMuscle?: string;
  muscleCategories?: string[]; secondaryMuscles?: string[]; targetedMuscles?: string[];
};
export type TrainingProfile = {
  preferences?: string | null; primaryGoal?: string; fitnessLevel?: string; weightKg?: number;
};
export function trainingPlan(profile: TrainingProfile, check?: SessionCheck) {
  const choices = readPreferences(profile.preferences);
  const level = choices ? fitnessFromExperience(choices.experience) : profile.fitnessLevel;
  const avoid = new Set<string>([...choices?.avoid ?? [], ...choices?.restrictions ?? []]);
  const light = avoid.has("light_load") || avoid.has("heavy");
  const tired = check?.stress === "high" || check?.sleep === "under_5" || check?.sleep === "5_6";
  const easy = tired || light || choices?.challenge === "easy";
  const beginner = level === "beginner";
  const target = choices?.targetWeightKg;
  const building = Boolean(target && profile.weightKg && target > profile.weightKg);
  const priority = profile.primaryGoal === "general_fitness" && building ? "muscle_gain" : profile.primaryGoal;
  return { choices, goal: priority, beginner, level, avoid, easy, tired, light,
    restricted: Boolean(avoid.size || choices?.protect.length || choices?.floor === "no" || choices?.equipment.length) };
}
export type TrainingPlan = ReturnType<typeof trainingPlan>;

const floor = /\b(?:floor|planks?|push ?ups?|sit ?ups?|burpees?|glute bridge|dead bug|bird dog|kneeling|mountain climber|crunch|superman|hollow hold|donkey kick|handstand|fire hydrant|bear crawl|turkish get up|ab wheel|quadruped|mat)\b/;
const overhead = /\b(?:overhead|over head|military|shoulder press|arnold|push press|thruster|jerk|snatch|handstand|pull ?ups?|chin ?ups?|pullovers?|pull ?downs?|behind the neck|hanging|pike push|z press)\b/;
const jumping = /jump|hops?\b|bound|burpee|plyo|skipping|box leap/;
const running = /run(?:ning)?\b|treadmill|sprint|jog|shuttle/;
const hinge = /dead ?lift|bent over|good morning|swing|pendlay|pull through|back extension|\brdl\b|hip hinge/;
const twisting = /twist|rotat|rotary|wood ?chop|windmill|russian|bicycle crunch/;
const loadedSpine = /squat|overhead press|military|shoulder press|carry|clean|snatch|jerk|shrug/;
const advanced = /snatch|clean and|muscle up|handstand|pistol squat|dragon flag|one arm push|olympic|turkish get up|\bjerk\b|nordic curl|jump squat/;

const movementRules: Record<string, RegExp[]> = {
  jumping: [jumping], running: [running], overhead: [overhead], no_overhead: [overhead],
  deep_squats: [/squat|leg press|pistol|duck walk/],
  hip_thrusts: [/hip ?thrust|pelvic thrust|hip lift|bridge|pull through|frog pump/],
  hip_machines: [/abduct|adduct|inner thigh|outer thigh|hip open/],
  prone: [/prone|face down|chest supported|lying leg curl|lying hamstring|push ?up|plank|superman|nordic curl|burpee|mountain climber/],
  lunges: [/lunge|split squat/], bending: [hinge, /bend|flexion|crunch/], kneeling: [/kneel|quadruped|bird dog|donkey kick|nordic curl|ab wheel/],
  deadlifts: [/dead ?lift|\brdl\b/], low_impact: [jumping, running, /ballistic|explosive|high knees/],
  no_twisting: [twisting], no_spinal_load: [loadedSpine, hinge, twisting, /back extension|standing press|leg press|sit ?up|crunch/],
  light_load: [advanced, /heavy|max effort|powerlift|weighted|loaded carry/],
  heavy: [advanced, /heavy|max effort|powerlift|weighted|loaded carry/],
};

// Unknown or unclassified movements are excluded for protected areas. A named
// area blocks direct and common secondary loading, regardless of the split.
const jointRules: Record<string, RegExp[]> = {
  knees: [running, jumping, /knee|quad|hamstring|leg press|leg extension|leg curl|lunge|squat|step up|step down|deadlift|cycling|bike|stair|sled|wall sit|thruster|mountain climber/],
  shoulders: [overhead, /shoulder|delt|rotator|traps?|chest|pectoral|press|fly|flye|push ?up|dip\b|row|raise|plank|upright|shrug|face pull|swing|carry/],
  lower_back: [hinge, loadedSpine, twisting, /lower back|erector|lumbar|spinal|hyperextension|hip thrust|crunch|sit ?up|superman/],
  neck: [overhead, loadedSpine, /neck|cervical|trap|upright row|headstand|crunch|sit ?up/],
  wrists: [/wrist|forearm|grip|push ?up|handstand|press|curl|plank|row|pull|chin up|dip\b|carry|hang|deadlift|barbell|dumbbell|kettlebell|cable/],
  elbows: [/elbow|bicep|tricep|press|push|pull|row|curl|chin up|dip\b|throw|plank|skull crusher/],
  hips: [hinge, jumping, running, /hip|glute|adduct|abduct|squat|leg press|lunge|step up|stair|pelvi|leg raise|bike|sled/],
  ankles: [running, jumping, /ankle|calf|calves|soleus|squat|lunge|step up|leg press|stair|sled|toe raise|treadmill/],
};

function equipmentType(name: string): Preferences["equipment"][number] | undefined {
  if (/dumbbell/.test(name)) return "dumbbells";
  if (/kettlebell/.test(name)) return "kettlebells";
  if (/barbell|ez curl|trap bar|squat rack/.test(name)) return "barbells";
  if (/cable/.test(name)) return "cables";
  if (/band/.test(name)) return "bands";
  if (/body ?weight|no equipment|pull up bar|dip station/.test(name)) return "bodyweight";
  if (/machine|press|extension|curl|pec deck|pulldown|assisted|treadmill|bike|elliptical|rower/.test(name)) return "machines";
}

export function allowsEquipment(plan: TrainingPlan, equipment: string) {
  if (!plan.choices?.equipment.length) return true;
  const kind = equipmentType(normalizeExerciseValue(equipment));
  return !!kind && plan.choices.equipment.includes(kind);
}

function onFloor(text: string, machine: string) {
  if (/floor|kneel|quadruped|nordic curl|ab wheel|push ?up|plank|burpee|mountain climber|glute bridge/.test(text)) return true;
  return floor.test(text) && !/machine|bench|standing|hanging|seated/.test(text) ||
    (/body ?weight/.test(machine) && /lying|prone|supine|leg raise/.test(text));
}

export function allowsMovement(plan: TrainingPlan, row: Movement) {
  const choices = plan.choices;
  if (plan.avoid.has("hold") || !allowsEquipment(plan, row.machine)) return false;
  const movement = normalizeExerciseValue(row.exercise);
  const machine = normalizeExerciseValue(row.machine);
  const text = movement + " " + machine;
  if (choices?.equipment.length && /dumbbell|barbell|kettlebell|cable|bodyweight|band/.test(movement) && !allowsEquipment(plan, movement)) return false;
  if (choices?.floor === "no" && onFloor(text, machine)) return false;
  if ((plan.beginner || plan.easy) && advanced.test(text)) return false;
  for (const key of plan.avoid) if (movementRules[key]?.some(rule => rule.test(text))) return false;
  if (!choices?.protect.length) return true;
  const anatomy = normalizeExerciseValue([row.primaryMuscle, row.muscle, ...row.muscleCategories ?? [],
    ...row.secondaryMuscles ?? [], ...row.targetedMuscles ?? []].join(" "));
  if (!anatomy || !/press|squat|curl|extension|row|pull|raise|fly|push|step|thrust|bridge|lunge|lift|abduct|adduct|kickback|shrug|crunch|plank|dip\b|pec deck|chin up|crossover/.test(movement)) return false;
  return !choices.protect.some(area => jointRules[area].some(rule => rule.test(text + " " + anatomy)));
}

export function rankMovement(plan: TrainingPlan, row: Movement, recent: Set<string>) {
  const name = normalizeExerciseValue(row.exercise);
  const known = recent.has(name);
  const variety = plan.choices?.variety;
  let score = known ? (variety === "new" ? -5 : variety === "familiar" ? 5 : 0) : 0;
  if (plan.choices?.floor === "sometimes" && onFloor(name + " " + normalizeExerciseValue(row.machine), normalizeExerciseValue(row.machine))) score -= 2;
  if (plan.beginner || plan.easy) {
    if (/machine|supported|seated/.test(normalizeExerciseValue(row.machine + " " + name))) score += 2;
    if (hinge.test(name) || loadedSpine.test(name)) score -= 2;
  } else if (plan.goal === "strength" && /press|squat|row|deadlift|pull up/.test(name)) score += 1;
  return score;
}

export function tunePrescription(plan: TrainingPlan, original: {
  sets: number; repRangeLow: number; repRangeHigh: number; suggestedWeightKg: number | null;
}) {
  const { choices, goal, easy, beginner } = plan;
  if (!goal && !choices && !easy && !beginner) return original;
  const range = goal === "endurance" ? [12, 16] : goal === "strength" && !easy && !beginner ?
    [5, 8] : goal === "muscle_gain" ? [8, 12] : [10, 14];
  const adaptive = choices?.challenge === "auto" && plan.level === "advanced" && !easy;
  let sets = choices?.challenge === "challenging" || adaptive ? 4 : 3;
  if (beginner || choices?.activity === "very_active") sets = Math.min(sets, 2);
  if (easy) sets = Math.max(1, Math.min(2, sets - 1));
  return { sets, repRangeLow: range[0], repRangeHigh: range[1],
    suggestedWeightKg: easy || beginner ? null : original.suggestedWeightKg };
}

export const noCompatibleMovement = {
  code: "TRAINING_LIMITS",
  error: "There are no compatible movements for this session with your current equipment and limits. No workout was changed. Review your equipment or choose a different available session.",
};
