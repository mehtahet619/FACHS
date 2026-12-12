import { INDIAN_FOODS } from "../food-scanner/indianFoods";

// Recipe examples are separate from menu fields. Each row preserves the
// publisher's portion, kcal, protein, carbohydrate and fat (grams).
type Reference = {
  portion: string; calories: number; proteinG: number; carbsG: number; fatG: number;
  source: string; url?: string;
};
const examples = new Map<string, Reference>();
const recipes: [string, number, number, number, number, number][] = [
  ["paneer-angara", 150, 255, 10, 10, 20],
  ["dal-tadka", 150, 128, 6, 18, 5],
  ["paneer-bhurji", 150, 336, 15, 12, 26],
  ["vegetable-pulao", 150, 252, 5, 42, 8],
  ["jeera-rice", 150, 231, 4, 41, 6],
  ["kadai-paneer", 150, 222, 9, 9, 18],
  ["paneer-butter-masala", 150, 320, 11, 11, 27],
  ["paneer-tikka-masala", 150, 278, 8, 13, 22],
  ["chilli-paneer", 150, 350, 12, 21, 24],
  ["paneer-handi", 150, 270, 10, 9, 22],
  ["masala-dosa", 200, 368, 11, 62, 9],
  ["pav-bhaji", 350, 651, 13, 77, 34],
  ["chole-bhature", 350, 830, 18, 97, 42],
  ["butter-chicken", 150, 263, 18, 8, 18],
  ["chicken-biryani", 300, 540, 23, 59, 23],
  ["dal-makhani", 150, 213, 8, 21, 12],
  ["palak-paneer", 150, 201, 9, 9, 15],
  ["paneer-tikka", 30, 73, 4, 2, 5],
  ["matar-paneer", 150, 195, 8, 12, 14],
  ["malai-kofta", 150, 326, 7, 21, 25],
  ["shahi-paneer", 150, 336, 11, 12, 28],
  ["nargisi-kofta", 150, 224, 14, 5, 16],
  ["butter-naan", 95, 291, 7, 47, 8],
];
for (const [slug, grams, calories, proteinG, carbsG, fatG] of recipes) {
  examples.set(slug.split("-").join(" "), {
    portion: grams + " g", calories, proteinG, carbsG, fatG,
    source: "Tola", url: "https://tolafood.com/food/" + slug,
  });
}
examples.set("kaju paneer masala", {
  portion: "1 small cup", calories: 207, proteinG: 10.7, carbsG: 8.9, fatG: 14.3,
  source: "Clearcals", url: "https://clearcals.com/recipes/kaju-paneer-masala/",
});
examples.set("paneer kolhapuri", {
  portion: "1 small cup", calories: 178.2, proteinG: 6.5, carbsG: 7, fatG: 13.8,
  source: "Clearcals", url: "https://clearcals.com/recipes/paneer-kolhapuri/",
});
examples.set("paneer chatpata", {
  portion: "1 grilled recipe serving", calories: 190, proteinG: 11, carbsG: 7, fatG: 13,
  source: "Desi Family Kitchen", url: "https://desifamilykitchen.com/recipes/paneer-chatpata",
});
examples.set("chilli paneer dry", {
  portion: "1 recipe serving", calories: 350, proteinG: 12, carbsG: 20, fatG: 25,
  source: "Blinkit", url: "https://blinkit.com/recipe/chilli-paneer-dry/53533",
});

const aliases = new Map([
  ["kadhai paneer", "kadai paneer"], ["paneer kadhai", "kadai paneer"],
  ["handi paneer", "paneer handi"], ["paneer kohlapuri", "paneer kolhapuri"],
  ["veg pulao", "vegetable pulao"], ["dal fry", "dal tadka"],
  ["mutter paneer", "matar paneer"], ["chili paneer dry", "chilli paneer dry"],
]);
export function recipeExample(name: string, isVeg?: boolean): Reference | undefined {
  const key = name.trim().toLowerCase().replace(/\s+/g, " ");
  if (key === "nargis kofta" && isVeg === false) return examples.get("nargisi kofta");
  if (key === "nargisi kofta" && isVeg !== false) return undefined;
  const reference = examples.get(aliases.get(key) ?? key);
  if (reference) return reference;
  const food = INDIAN_FOODS.find(f => f.name.toLowerCase() === key || f.aliases.includes(key));
  if (!food || food.category === "packaged breakfast") return undefined;
  return { portion: "100 g", calories: food.caloriesKcal, proteinG: food.proteinG,
    carbsG: food.carbsG, fatG: food.fatG, source: "FACHS generic food reference" };
}

// Keep the best match from each branch before taking a second dish from any.
export function browseMenus<T extends { branch: number; nutritionConfidence: string }>(items: T[]) {
  const counts = new Map<number, number>();
  const priority = (item: T) => item.nutritionConfidence === "menu" ? 0 : item.nutritionConfidence === "reference" ? 1 : 2;
  return [...items].sort((a, b) => priority(a) - priority(b)).map(item => {
    const round = counts.get(item.branch) ?? 0;
    counts.set(item.branch, round + 1);
    return { item, round };
  }).sort((a, b) => a.round - b.round).slice(0, 20).map(entry => entry.item);
}
