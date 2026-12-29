const allergyGroups = [
  ["milk", "dairy", "paneer", "cheese", "curd", "yoghurt", "yogurt", "ghee", "butter", "cream", "whey", "dahi"],
  ["peanut", "peanuts", "groundnut", "groundnuts", "moongfali"],
  ["nut", "nuts", "tree nuts", "almond", "cashew", "kaju", "badam", "pistachio", "walnut", "peanut", "groundnut", "hazelnut", "pecan", "macadamia", "brazil nut", "moongfali"],
  ["gluten", "wheat", "atta", "maida", "roti", "naan", "barley", "rye", "chapati", "paratha", "semolina", "bread"],
  ["shellfish", "shrimp", "prawn", "crab", "lobster", "oyster", "mussel", "scallop"],
  ["sesame", "til", "tahini"],
  ["soy", "soya", "tofu", "soybean"],
  ["egg", "eggs", "omelet", "omelette", "anda"],
];
function words(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function allergyTerms(allergies: string) {
  return allergies.split(",").map(words).filter(Boolean)
    .flatMap(a => allergyGroups.find(group => group.includes(a) || group.some(term => term + "s" === a)) ?? [a]);
}

export function hasListedAllergen(description: string, allergies: string) {
  const text = " " + words(description) + " ";
  return allergyTerms(allergies).some(term => text.includes(" " + term + " ") || text.includes(" " + term + "s "));
}
