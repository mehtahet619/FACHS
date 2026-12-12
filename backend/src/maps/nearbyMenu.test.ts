import { browseMenus, recipeExample } from "../modules/food/menuNutrition";
import { test } from "vitest";
import assert from "node:assert/strict";
import { ApifySwiggyMapsProvider } from "./apifySwiggyProvider";

test("menu entries retain branch, portion and declared macros", () => {
  const provider = new ApifySwiggyMapsProvider("fixture");
  const restaurants = provider["normalizeRestaurants"]([
    { id: "1", name: "Cafe", distance: "2 km" },
    { id: "2", name: "Cafe", distance: "850 m" },
  ]);
  type Rows = Parameters<typeof provider["normalizeDishes"]>[0];
  const items = provider["extractEmbeddedMenuItems"]([{
    restaurantId: "2", menus: [{ name: "Starters", items: [
      { name: "Paneer Tikka", nutrition: { servingSize: "160 g", calories: "255 kcal", protein: "23.5 g", fat: 0, carbs: "12 g" } },
    ] }],
  }] as unknown as Rows);
  const dishes = provider["normalizeDishes"]([...items,
    { restaurantId: "1", name: "Paneer Tikka", description: "Protein: 9 mg | Calories: 200 kcal" },
    { restaurantId: "1", name: "Sold out", inStock: "0" },
    { restaurantName: "Cafe", name: "Unknown branch" },
  ] as unknown as Rows, restaurants);
  assert.equal(dishes.length, 2);
  const [east, west] = provider["transformToNearbyPlaces"](restaurants, dishes, 21, 72, "");
  const dish = east.dishes[0];
  assert.deepEqual([dish.servingSize, dish.estCalories, dish.estProteinG, dish.estCarbsG, dish.estFatG],
    ["160 g", 255, 23.5, 12, 0]);
  assert.equal(west.dishes[0].estProteinG, undefined);
  assert.equal(west.dishes[0].estCalories, 200);
  assert.notEqual(east.id, west.id);
});

test("Bharuch menu keeps unsupported variants separate from recipe examples", () => {
  const names = ["Paneer Handi","Paneer Angara","Kadhai Paneer","Kaju Paneer Masala","Paneer Butter Masala","Paneer Tikka Masala","Cheese Paneer Butter Masala","Paneer Chatpata","Nargis Kofta","Paneer Laziz","Paneer Kohlapuri","Dal Tadka","Dal Fry","Paneer Bhurji","Paneer Toofani","Dal Fry Butter","Veg Pulao","Jeera Rice","Chilli Paneer Dry","Paneer Schezwan Dry"];
  const references = names.map(name => recipeExample(name, true)).filter(Boolean);
  assert.equal(references.length, 14);
  for (const row of references) {
    assert.ok(row?.portion && row.source);
    assert.ok([row.calories, row.proteinG, row.carbsG, row.fatG].every(Number.isFinite));
  }
  assert.equal(recipeExample("Cheese Paneer Butter Masala"), undefined);
  assert.equal(recipeExample("Paneer Tikka Masala Combo"), undefined);
  assert.equal(recipeExample("Nargis Kofta", true), undefined);
});

test("a large first menu cannot crowd out another outlet", () => {
  const menu = Array.from({ length: 25 }, () => ({ branch: 0, nutritionConfidence: "menu" }));
  const results = browseMenus([...menu, { branch: 1, nutritionConfidence: "reference" }]);
  assert.equal(results.length, 20);
  assert.equal(results[1].branch, 1);
});

test("menu panel stays per 100 g even when the order weighs 280 g", () => {
  const provider = new ApifySwiggyMapsProvider("fixture");
  const result = provider["nutrition"]({
    description: "Nutrition (Per 100g): Energy (Kcal): 200, Carbohydrate(g): 12, Protein(g): 11.5, Fat(g): 12 Serving Size: 280 g",
  });
  assert.deepEqual(result, { servingSize: "per 100 g", calories: 200, carbsG: 12, proteinG: 11.5, fatG: 12 });
});
