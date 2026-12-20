import type { NearbyPlace } from "../../maps/provider";
import { distanceKm } from "../../maps/osmProvider";
import { compatibleDietTypes } from "../nutrition/nutritionEngine";

type Dish = NearbyPlace["dishes"][number];
type MealProfile = { dietaryPref: string; allergies?: string | null };

// The cache contains only provider data. Apply the current origin, radius and
// profile after every cache hit, without modifying another user's results.
export function withinRadius(places: NearbyPlace[], lat: number, lng: number, radiusKm: number): NearbyPlace[] {
  return places.flatMap(place => {
    const { latitude, longitude } = place;
    const hasCoords = typeof latitude === "number" && Math.abs(latitude) <= 90 &&
      typeof longitude === "number" && Math.abs(longitude) <= 180;
    const km = hasCoords ? distanceKm(lat, lng, latitude, longitude) : place.distanceKm;
    if (!Number.isFinite(km) || km < 0 || km > radiusKm) return [];
    return [{ ...place, distanceKm: km, latitude: hasCoords ? latitude : undefined, longitude: hasCoords ? longitude : undefined }];
  });
}

export function matchesMenuDiet(dish: Dish, pref: string): boolean {
  if (pref === "non_vegetarian") return true;
  const type = dish.dietType ?? (dish.isVeg === true ? "vegetarian" : undefined);
  if (!type || (dish.isVeg === false && type !== "eggetarian")) return false;
  if (!["vegan", "vegetarian", "eggetarian", "veg"].includes(pref)) return false;
  return compatibleDietTypes(pref === "veg" ? "vegetarian" : pref).includes(type);
}

const allergyGroups = [
  ["milk", "dairy", "paneer", "cheese", "curd", "yoghurt", "yogurt", "ghee", "butter", "cream", "whey", "dahi"],
  ["peanut", "peanuts", "groundnut", "groundnuts", "moongfali"],
  ["nut", "nuts", "almond", "cashew", "kaju", "badam", "pistachio", "walnut", "peanut"],
  ["soy", "soya", "tofu", "soybean"],
  ["egg", "eggs", "omelet", "omelette", "anda"],
];
function words(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function allergyTerms(allergies: string) {
  return allergies.split(",").map(words).filter(Boolean)
    .flatMap(a => allergyGroups.find(group => group.includes(a)) ?? [a]);
}

export function postWorkoutMeals(places: NearbyPlace[], profile: MealProfile) {
  const exclude = allergyTerms(profile.allergies || "");
  const seen = new Set<string>();
  const matches = [...places].sort((a, b) => a.distanceKm - b.distanceKm).flatMap(place => {
    if (!place.name?.trim() || place.isOpenNow === false) return [];
    return place.dishes.filter(d => {
      if (!d.name?.trim() || d.inStock === false || !matchesMenuDiet(d, profile.dietaryPref)) return false;
      const text = " " + words([d.name, d.description, d.category, d.allergens, d.dietType === "eggetarian" ? "egg" : ""].join(" ")) + " ";
      if (exclude.some(term => text.includes(" " + term + " ") || text.includes(" " + term + "s "))) return false;
      const key = JSON.stringify([place.id, d.name.trim().toLowerCase()]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort((a, b) => Number(b.inStock === true) - Number(a.inStock === true) ||
      Number(Boolean(b.servingSize && b.estProteinG)) - Number(Boolean(a.servingSize && a.estProteinG)))
      .map((d, round) => ({
        round, dishName: d.name, restaurantName: place.name, locality: place.locality,
        latitude: place.latitude, longitude: place.longitude, distanceKm: Math.round(place.distanceKm * 100) / 100,
        restaurantUrl: place.restaurantUrl, priceInr: d.estPriceInr > 0 ? d.estPriceInr : undefined,
        isOpenNow: place.isOpenNow, inStock: d.inStock, proteinG: d.estProteinG, servingSize: d.servingSize,
      }));
  });
  // Offer different outlets first, then fill any remaining slots from the nearest menus.
  return matches.sort((a, b) => a.round - b.round).slice(0, 3).map(({ round, ...meal }) => meal);
}
