import { test } from "node:test";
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
