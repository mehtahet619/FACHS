import { z } from "zod";

export const diet = z.enum(["vegetarian", "vegan", "non_vegetarian", "eggetarian", "jain"]);
export const foodPreferences = z.object({
  dietaryPref: diet,
  allergies: z.array(z.string().trim().min(1).max(64).regex(/^[^,]+$/)).max(40).default([]),
  meals: z.number().int().min(2).max(5),
});

export const trainingPreferences = z.object({
  targetWeightKg: z.number().positive().max(700).nullable().optional(),
  activity: z.enum(["sedentary", "light", "moderate", "very_active"]),
  experience: z.enum(["new", "under_3m", "3_6m", "6_12m", "1_3y", "3y_plus"]),
  challenge: z.enum(["easy", "moderate", "challenging", "auto"]),
  equipment: z.array(z.enum(["machines", "dumbbells", "barbells", "cables", "kettlebells", "bodyweight", "bands"])).max(7).default([]),
  floor: z.enum(["yes", "sometimes", "no"]).optional(),
  variety: z.enum(["familiar", "balanced", "new"]).optional(),
  protect: z.array(z.enum(["knees", "shoulders", "lower_back", "neck", "wrists", "elbows", "hips", "ankles"])).max(8).default([]),
  avoid: z.array(z.enum(["jumping", "running", "deep_squats", "overhead", "heavy", "hip_thrusts", "hip_machines", "lunges", "prone", "deadlifts", "bending", "kneeling"])).max(12).default([]),
  // Structured choices only. No diagnoses, free text or health history in prompts.
  restrictions: z.array(z.enum(["low_impact", "light_load", "no_twisting", "no_spinal_load", "no_overhead", "hold"])).max(6).default([]),
}).strict();

export const sessionCheck = z.object({
  sleep: z.enum(["under_5", "5_6", "6_7", "7_8", "8_plus", "skip"]),
  stress: z.enum(["low", "moderate", "high", "variable", "skip"]),
}).strict();

export type Preferences = z.infer<typeof trainingPreferences>;
export type SessionCheck = z.infer<typeof sessionCheck>;

export function readPreferences(value: string | null | undefined): Preferences | undefined {
  // A missing profile is a legacy account. Never drop exclusions on malformed data.
  if (value == null) return undefined;
  return trainingPreferences.parse(JSON.parse(value));
}

export function fitnessFromExperience(experience: Preferences["experience"]) {
  if (["new", "under_3m", "3_6m"].includes(experience)) return "beginner";
  return experience === "3y_plus" ? "advanced" : "intermediate";
}
