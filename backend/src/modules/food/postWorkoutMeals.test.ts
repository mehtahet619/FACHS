import { test } from "vitest";
import assert from "node:assert/strict";
import type { NearbyPlace } from "../../maps/provider";
import { ApifySwiggyMapsProvider } from "../../maps/apifySwiggyProvider";
import { postWorkoutMeals, withinRadius } from "./postWorkoutMeals";

const place = (id: string, distanceKm: number, fields: Partial<NearbyPlace> = {}): NearbyPlace => ({
  id, name: id, distanceKm, isOpenNow: null, source: "test", rating: null, priceRange: "",
  dishes: [{ name: id + " meal", estPriceInr: 0, isVeg: true }], ...fields,
});
const veg = { dietaryPref: "vegetarian" };

test("use current coordinates in preference to stale distances, enforce the unrounded radius and preserve the cache", () => {
  const places = [
    place("outside", 0.1, { latitude: 21.8, longitude: 73 }),
    place("inside", 8, { latitude: 21.704, longitude: 73 }),
    place("edge", 3), place("beyond", 3.001), place("negative", -1), place("unknown", NaN),
  ];
  const nearby = withinRadius(places, 21.7, 73, 3);
  assert.deepEqual(nearby.map(p => p.id), ["inside", "edge"]);
  assert.equal(nearby[0].distanceKm.toFixed(2), "0.44");
  assert.equal(places[1].distanceKm, 8);
  assert.deepEqual(withinRadius(places, 21.8, 73, 1).map(p => p.id), ["outside"]);
});

test("menu labels survive the provider, including vegan, egg-only and mixed dishes", () => {
  const provider = new ApifySwiggyMapsProvider("fixture");
  type Rows = Parameters<typeof provider["normalizeDishes"]>[0];
  const restaurants = provider["normalizeRestaurants"]([
    { id: "a", name: "Cafe", distance: "860m" }, { id: "b", name: "Closed", distance: "500 m", isOpen: "false" },
    { id: "c", name: "Unknown", distance: "2 mins" },
  ] as unknown as Rows);
  const rows = [
    { name: "Tofu", isVegan: true }, { name: "Paneer", isVeg: 1 },
    { name: "Egg roll", isVeg: 0, itemAttribute: { vegClassifier: "EGG" } },
    { name: "Chicken egg roll", isVeg: false }, { name: "Unlabelled" },
    { name: "Unavailable", inStock: "sold out", isVeg: 1 },
  ].map(row => ({ restaurantId: "a", ...row }));
  const dishes = provider["normalizeDishes"](rows as unknown as Rows, restaurants);
  const places = provider["transformToNearbyPlaces"](restaurants, dishes, 21, 73, "");
  assert.equal(places.length, 2);
  assert.equal(places[0].isOpenNow, false);
  assert.equal(places[1].distanceKm, 0.86);
  const names = (dietaryPref: string, allergies = "") =>
    postWorkoutMeals(places, { dietaryPref, allergies }).map(d => d.dishName);
  assert.deepEqual(names("vegan"), ["Tofu"]);
  assert.deepEqual(names("vegetarian"), ["Tofu", "Paneer"]);
  assert.deepEqual(names("eggetarian"), ["Tofu", "Paneer", "Egg roll"]);
  assert.deepEqual(names("non_vegetarian", "soy, dairy, egg"), ["Unlabelled"]);
  assert.deepEqual(names("unknown"), []);
});

test("skip closed places, sold-out, duplicate and allergy matches, then diversify the nearest three", () => {
  const places = [
    place("closed", 0.1, { isOpenNow: false }), place("second", 1), place("third", 2),
    place("map only", 0.2, { dishes: [] }),
    place("first", 0.5, { dishes: [
      { name: "Sold out", inStock: false }, { name: "Snack", allergens: "Peanuts" },
      { name: "Dip", description: "groundnut oil" }, { name: "Dal" }, { name: "DAL" }, { name: "Rice" },
    ].map(d => ({ ...d, estPriceInr: 0, isVeg: true })) }),
  ];
  const profile = { ...veg, allergies: "peanut" };
  assert.deepEqual(postWorkoutMeals(places, profile).map(d => d.dishName), ["Dal", "second meal", "third meal"]);
  assert.deepEqual(postWorkoutMeals(places.slice(3), profile).map(d => d.dishName), ["Dal", "Rice"]);
  assert.deepEqual(postWorkoutMeals([places[3]], profile), []);
  assert.equal(postWorkoutMeals(places, veg)[0].dishName, "Snack");
});

test("an egg exclusion uses menu labels and whole words", () => {
  const meals = place("cafe", 1, { dishes: [
    { name: "Veggie wrap", isVeg: true, estPriceInr: 0 },
    { name: "Breakfast roll", dietType: "eggetarian", estPriceInr: 0 },
  ] });
  assert.deepEqual(postWorkoutMeals([meals], { dietaryPref: "eggetarian", allergies: "egg" })
    .map(d => d.dishName), ["Veggie wrap"]);
});
