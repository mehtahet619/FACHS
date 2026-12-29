import { startHarness } from "./helpers/foodHarness";
import express from "express";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { allowsMovement, rankMovement, trainingPlan, tunePrescription } from "../modules/workouts/personalization";
import { matchesFoodChoices } from "../modules/food/postWorkoutMeals";
import { computeMacroTargets, generateMealPlanFromFoods } from "../modules/nutrition/nutritionEngine";

const options = { experience: "1_3y", activity: "light", challenge: "challenging" };
const training = (changes = {}) => ({ primaryGoal: "strength", preferences: JSON.stringify({ ...options, ...changes }) });
const original = { sets: 3, repRangeLow: 8, repRangeHigh: 12, suggestedWeightKg: 25 };
const press = { exercise: "Dumbbell Bench Press", machine: "Dumbbell", primaryMuscle: "Chest" };
const profile = {
  name: "Example", age: 28, gender: "female", heightCm: 166, weightKg: 60, primaryGoal: "strength", fitnessLevel: "advanced",
  daysPerWeek: 3, sessionMinutes: 45, dailyBudget: 0,
  preferences: { ...options, targetWeightKg: 65, floor: "no", avoid: ["hip_thrusts"], restrictions: ["no_overhead"], equipment: ["dumbbells"] },
};

describe("movement selection", () => {
  it("uses explicit comfort choices for everyone", () => {
    const hip = { exercise: "Hip Thrust", machine: "Barbell" };
    for (const gender of ["female","male","prefer_not_to_say"]) {
      const person = { ...training(), gender };
      expect(allowsMovement(trainingPlan(person), hip)).toBe(true);
      expect(allowsMovement(trainingPlan({ ...person, ...training({ avoid: ["hip_thrusts"] }) }), hip)).toBe(false);
    }
  });
  it("blocks excluded positions, equipment and joint loading, including secondary muscles", () => {
    const plan = trainingPlan(training({ floor:"no", avoid:["hip_machines","prone"], restrictions:["no_overhead"], protect:["knees"] }));
    expect(allowsMovement(plan, press)).toBe(true);
    for (const name of ["Kneeling Cable Crunch", "Seated Hip Adduction", "Floor Press", "Prone Row", "Military Press", "Leg Extension"]) {
      expect(allowsMovement(plan, { ...press, machine: "Machine", exercise:name }), name).toBe(false);
    }
    expect(allowsMovement(plan, { ...press, secondaryMuscles:["quadriceps"] })).toBe(false);
    expect(allowsMovement(trainingPlan(training({ equipment:["machines"] })), press)).toBe(false);
    expect(allowsMovement(trainingPlan(training({ restrictions:["hold"] })), press)).toBe(false);
  });
  it("changes ranking for familiarity and starting volume for activity and experience", () => {
    const recent = new Set(["dumbbell bench press"]);
    expect(rankMovement(trainingPlan(training({variety:"familiar"})), press, recent)).toBeGreaterThan(0);
    expect(rankMovement(trainingPlan(training({variety:"new"})), press, recent)).toBeLessThan(0);
    for (const change of [{activity:"very_active"},{experience:"new"},{challenge:"easy"}]) {
      expect(tunePrescription(trainingPlan(training(change)),original).sets).toBeLessThan(4);
    }
    expect(tunePrescription(trainingPlan(training({experience:"new"})),original).suggestedWeightKg).toBeNull();
    expect(tunePrescription(trainingPlan({}),original)).toEqual(original);
  });
  it("treats sleep and stress as independent session inputs, with no carryover", () => {
    const person = training();
    const defaultSession = tunePrescription(trainingPlan(person),original);
    expect(defaultSession).toMatchObject({sets:4,repRangeLow:5});
    for (const check of [{sleep:"5_6",stress:"low"}, {sleep:"8_plus",stress:"high"}] as const) {
      expect(tunePrescription(trainingPlan(person,check),original)).toMatchObject({sets:2,suggestedWeightKg:null});
    }
    expect(tunePrescription(trainingPlan(person,{sleep:"skip",stress:"skip"}),original)).toEqual(defaultSession);
    expect(tunePrescription(trainingPlan(person),original)).toEqual(defaultSession);
  });
});

describe("saved choices", () => {
  let h: Awaited<ReturnType<typeof startHarness>>;
  let server: ReturnType<ReturnType<typeof express>["listen"]>;
  let url: string;
  beforeAll(async () => {
    h = await startHarness();
    const {userRouter} = await import("../modules/user/routes.js");
    const app = express();
    app.use(express.json());
    app.use("/user",userRouter);
    await new Promise<void>(resolve => { server = app.listen(0,"127.0.0.1",resolve); });
    url = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  });
  afterAll(async () => {
    server?.close();
    await h?.close();
  });
  async function request(token:string, path:string, body?:unknown, expected=200) {
    const response = await fetch(url + "/user/" + path, {
      method: body ? "PUT" : "GET", headers: {Authorization:"Bearer "+token,"Content-Type":"application/json"},
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json();
    expect(response.status, JSON.stringify(data)).toBe(expected);
    return data;
  }
  it("saves training without diet, rejects invalid limits and preserves first-use food choices on edits", async () => {
    const {token} = await h.makeUser("preferences");
    const saved = await request(token,"profile",profile);
    expect(saved.profile).toMatchObject({ dietaryPref:null,meals:null,fitnessLevel:"intermediate",preferences:profile.preferences });
    const food = {dietaryPref:"jain",allergies:["dairy","peanuts"],meals:3};
    await request(token,"food-preferences",{...food,meals:0},400);
    await request(token,"food-preferences",food);
    await request(token,"profile",{...profile,preferences:{...options,avoid:["invalid"]}},400);
    await request(token,"profile",{...profile,preferences:undefined,weightKg:62});
    expect(await request(token,"profile")).toMatchObject({...food,weightKg:62,preferences:profile.preferences});
    const other = await h.makeUser("separate");
    await request(other.token,"profile",{...profile,preferences:undefined});
    expect(await request(other.token,"profile")).toMatchObject({preferences:null,meals:null,dietaryPref:null});
  });
  it("applies saved preferences to the real catalogue and keeps the shorter prescription session-specific", async () => {
    const {token,userId} = await h.makeUser("catalogue");
    await request(token,"profile",profile);
    const person = await h.db.get<{preferences:string;primaryGoal:string}>("SELECT * FROM UserProfile WHERE userId=?",userId);
    const { generateWorkout } = await import("../modules/workouts/workoutGenerator.js");
    for (const stress of ["high","low"] as const) {
      const plan = trainingPlan(person!,{sleep:"7_8",stress});
      const built = await generateWorkout(h.db,userId,"Push",45,{plan,lockToMuscles:["Chest","Shoulders","Triceps"],equipmentMode:"FULL_GYM"});
      expect(built.exercises.length).toBeGreaterThan(0);
      for (const ex of built.exercises) {
        expect(ex.machine).toBe("Dumbbell");
        expect(ex.exerciseName).not.toMatch(/overhead|shoulder press|arnold|floor|kneel|push up/i);
        expect(ex.sets).toBe(stress==="high"?2:4);
      }
    }
    const noMatch = await generateWorkout(h.db,userId,"Push",45,{plan:trainingPlan(person!),equipmentMode:"SCANNED",scannedEquipmentIds:[]});
    expect(noMatch.exercises).toEqual([]);
  });
});

it("uses a target and outside activity in estimates and respects meal count, diet and listed allergens", () => {
  const base = {...profile,primaryGoal:"fat_loss"};
  const targets = computeMacroTargets(base);
  expect(computeMacroTargets({...base,targetWeightKg:60}).calorieTarget).toBeGreaterThan(targets.calorieTarget);
  expect(computeMacroTargets({...base,activity:"very_active"}).calorieTarget).toBeGreaterThan(targets.calorieTarget);
  const dish = {name:"Jain rice",isVeg:true,estPriceInr:100};
  const pref = {dietaryPref:"jain",allergies:"milk,peanut"};
  expect(matchesFoodChoices(dish,pref)).toBe(true);
  expect(matchesFoodChoices({...dish,description:"with paneer"},pref)).toBe(false);
  expect(matchesFoodChoices({...dish,name:"Rice"},pref)).toBe(false);
  const rows = ["lunch","dinner","breakfast","snack"].flatMap(mealSlot=>["Groundnut salad","Dal"].map(name=>({
    name,mealSlot,id:mealSlot+name,dietType:"vegetarian",estPriceInr:45,calories:450,proteinG:12,fatG:10,carbsG:65,allergens:"",
  })));
  for (const meals of [2,3,4,5]) {
    const plan = generateMealPlanFromFoods(rows,{targets,meals,dailyBudget:0,dietaryPref:"vegetarian",allergies:["peanuts"]});
    expect(Object.keys(plan.slots)).toHaveLength(meals);
    expect(Object.values(plan.slots).every(m=>m.name==="Dal")).toBe(true);
  }
});
