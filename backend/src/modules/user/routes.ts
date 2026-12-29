import { Router } from "express";
import { v4 as uuidv4 } from "uuid";
import { z } from "zod";
import { db, nowIso } from "../../db/client";
import { requireAuth, AuthedRequest } from "../../common/auth";
import { computeMacroTargets } from "../nutrition/nutritionEngine";

import { diet, fitnessFromExperience, foodPreferences, readPreferences, trainingPreferences } from "./preferences";

export const userRouter = Router();
userRouter.use(requireAuth);

const profileSchema = z.object({
  name: z.string().min(1),
  age: z.number().int().positive(),
  gender: z.enum(["male", "female", "other", "non_binary", "prefer_not_to_say"]),
  heightCm: z.number().positive(),
  weightKg: z.number().positive(),
  fitnessLevel: z.enum(["beginner", "intermediate", "advanced"]),
  primaryGoal: z.enum(["muscle_gain", "fat_loss", "body_recomposition", "strength", "general_fitness", "endurance"]),
  daysPerWeek: z.number().int().min(1).max(7),
  // Older onboarding clients may not send a session duration yet.
  sessionMinutes: z.number().int().positive().default(60),
  preferences: trainingPreferences.optional(),
  dietaryPref: diet.optional(),
  allergies: foodPreferences.shape.allergies.optional(),
  foodLikes: z.array(z.string()).optional(),
  dailyBudget: z.number().nonnegative(),
});

userRouter.get("/profile", async (req: AuthedRequest, res) => {
  const userId = req.userId!;
  const started = Date.now();
  const log = (label: string) => {
    console.info(`[TRACE] GET /user/profile:${label} durationMs=${Date.now() - started}`);
  };

  log("profile-query:start");
  const profile = await db.get<any>(`SELECT * FROM UserProfile WHERE userId = ?`, userId);
  const nutritionTargets = await db.get<any>(`SELECT calorieTarget, proteinTargetG, carbTargetG, fatTargetG FROM NutritionProfile WHERE userId = ?`, userId);
  log("profile-query:end");
  if (!profile) return res.status(404).json({ error: "Profile not created yet" });
  log("response ready");
  return res.json({
    ...profile,
    preferences: readPreferences(profile.preferences) ?? null,
    dietaryPref: profile.dietaryPref || null,
    allergies: (profile.allergies || "").split(",").filter(Boolean),
    foodLikes: (profile.foodLikes || "").split(",").filter(Boolean),
    nutritionTargets: nutritionTargets ? { calorieTarget: nutritionTargets.calorieTarget, proteinTargetG: nutritionTargets.proteinTargetG, carbTargetG: nutritionTargets.carbTargetG, fatTargetG: nutritionTargets.fatTargetG } : null,
  });
});

// Saving first-use food choices must never rewrite the training profile.
userRouter.put("/food-preferences", async (req: AuthedRequest, res) => {
  const parsed = foodPreferences.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Check your diet, allergies and meal count." });
  const { dietaryPref, allergies, meals } = parsed.data;
  const existing = await db.get<{id:string}>(`SELECT id FROM UserProfile WHERE userId=?`, req.userId!);
  if (!existing) return res.status(404).json({ error: "Complete your profile first." });
  await db.run(`UPDATE UserProfile SET dietaryPref=?, allergies=?, meals=?, updatedAt=? WHERE userId=?`,
    dietaryPref, allergies.join(","), meals, nowIso(), req.userId!);
  return res.json({ dietaryPref, allergies, meals });
});

// This single endpoint doubles as "complete onboarding" for the MVP: saving
// the profile also (re)computes and stores nutrition targets so the
// nutrition module has something to work with immediately.
userRouter.put("/profile", async (req: AuthedRequest, res) => {
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
  }
  const data = parsed.data;
  const userId = req.userId!;
  const ts = nowIso();

  const existing = await db.get<{ id: string; preferences?: string }>(`SELECT id, preferences FROM UserProfile WHERE userId = ?`, userId);
  const preferences = data.preferences ?? readPreferences(existing?.preferences);
  const preferencesJson = preferences ? JSON.stringify(preferences) : null;
  const level = preferences ? fitnessFromExperience(preferences.experience) : data.fitnessLevel;

  if (existing) {
    await db.run(
      `UPDATE UserProfile SET name=?, age=?, gender=?, heightCm=?, weightKg=?, fitnessLevel=?, primaryGoal=?, daysPerWeek=?, sessionMinutes=?, preferences=?, dietaryPref=COALESCE(?, dietaryPref), allergies=COALESCE(?, allergies), foodLikes=COALESCE(?, foodLikes), dailyBudget=?, updatedAt=? WHERE userId=?`
    ,
      data.name,
      data.age,
      data.gender,
      data.heightCm,
      data.weightKg,
      level,
      data.primaryGoal,
      data.daysPerWeek,
      data.sessionMinutes,
      preferencesJson,
      data.dietaryPref ?? null,
      data.allergies?.join(",") ?? null,
      data.foodLikes?.join(",") ?? null,
      data.dailyBudget,
      ts,
      userId
    );
  } else {
    await db.run(
      `INSERT INTO UserProfile (id, userId, name, age, gender, heightCm, weightKg, fitnessLevel, primaryGoal, daysPerWeek, sessionMinutes, preferences, dietaryPref, allergies, foodLikes, dailyBudget, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ,
      uuidv4(),
      userId,
      data.name,
      data.age,
      data.gender,
      data.heightCm,
      data.weightKg,
      level,
      data.primaryGoal,
      data.daysPerWeek,
      data.sessionMinutes,
      preferencesJson,
      data.dietaryPref ?? "",
      data.allergies?.join(",") ?? "",
      data.foodLikes?.join(",") ?? "",
      data.dailyBudget,
      ts,
      ts
    );
  }

  await db.run(`UPDATE "User" SET name=?, updatedAt=? WHERE id=?`, data.name, ts, userId);

  const targets = computeMacroTargets({
    weightKg: data.weightKg,
    heightCm: data.heightCm,
    age: data.age,
    gender: data.gender,
    daysPerWeek: data.daysPerWeek,
    primaryGoal: data.primaryGoal,
    activity: preferences?.activity,
    targetWeightKg: preferences?.targetWeightKg,
  });

  const existingNutrition = await db.get<{ id: string }>(`SELECT id FROM NutritionProfile WHERE userId = ?`, userId);

  if (existingNutrition) {
    await db.run(
      `UPDATE NutritionProfile SET calorieTarget=?, proteinTargetG=?, carbTargetG=?, fatTargetG=?, updatedAt=? WHERE userId=?`
    , targets.calorieTarget, targets.proteinTargetG, targets.carbTargetG, targets.fatTargetG, ts, userId);
  } else {
    await db.run(
      `INSERT INTO NutritionProfile (id, userId, calorieTarget, proteinTargetG, carbTargetG, fatTargetG, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)`
    , uuidv4(), userId, targets.calorieTarget, targets.proteinTargetG, targets.carbTargetG, targets.fatTargetG, ts);
  }

  const profile = await db.get<any>(`SELECT * FROM UserProfile WHERE userId = ?`, userId);
  return res.json({ profile: { ...profile, preferences: preferences ?? null, dietaryPref: profile?.dietaryPref || null }, nutritionTargets: targets });
});
