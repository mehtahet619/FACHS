import 'package:flutter/material.dart';
import '../theme/app_theme.dart';
import '../api/api_client.dart';

class Choices extends StatelessWidget {
  final String title;
  final Map<String, String> items;
  final Object? selected;
  final ValueChanged<String> onTap;
  const Choices(this.title, this.items, this.selected, this.onTap, {super.key});

  @override
  Widget build(BuildContext context) => Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(title,
            style: const TextStyle(
                color: AppColors.ink, fontWeight: FontWeight.w700)),
        const SizedBox(height: 6),
        Wrap(spacing: 8, runSpacing: 4, children: [
          for (final item in items.entries)
            FilterChip(
              selected: selected is Set<String>
                  ? (selected as Set<String>).contains(item.key)
                  : selected == item.key,
              selectedColor: AppColors.mint,
              label: Text(item.value),
              onSelected: (_) => onTap(item.key),
            )
        ])
      ]));
}

Future<Map<String, String>?> askReadiness(BuildContext context) {
  String? sleep, stress;
  return showModalBottomSheet<Map<String, String>>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
          builder: (ctx, update) => SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 30),
              child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text("How are you feeling?",
                        style: Theme.of(ctx).textTheme.headlineMedium),
                    const SizedBox(height: 14),
                    Choices(
                        "Sleep last night",
                        const {
                          "under_5": "<5 h",
                          "5_6": "5–6 h",
                          "6_7": "6–7 h",
                          "7_8": "7–8 h",
                          "8_plus": "8+ h"
                        },
                        sleep,
                        (v) => update(() => sleep = v)),
                    Choices(
                        "Stress right now",
                        const {
                          "low": "Low",
                          "moderate": "Moderate",
                          "high": "High",
                          "variable": "Varies"
                        },
                        stress,
                        (v) => update(() => stress = v)),
                    MintButton(
                        label: "Build my workout",
                        onPressed: () => Navigator.pop(ctx, {
                              "sleep": sleep ?? "skip",
                              "stress": stress ?? "skip"
                            })),
                    Center(
                        child: TextButton(
                            onPressed: () => Navigator.pop(
                                ctx, {"sleep": "skip", "stress": "skip"}),
                            child: const Text("Skip this time"))),
                  ]))));
}

Future<bool> foodChoices(BuildContext context, {bool edit = false}) async {
  final profile = await ApiClient.instance.get("/user/profile");
  if (!context.mounted) return false;
  String? diet = profile['dietaryPref'];
  String? meals = profile['meals']?.toString();
  if (!edit && diet != null && diet.isNotEmpty && meals != null) return true;
  String allergies = (profile['allergies'] as List? ?? []).join(', ');
  final choices = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
          builder: (ctx, update) => SingleChildScrollView(
              padding: EdgeInsets.fromLTRB(
                  20, 0, 20, MediaQuery.viewInsetsOf(ctx).bottom + 30),
              child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text("Your food preferences",
                        style: Theme.of(ctx).textTheme.headlineMedium),
                    const SizedBox(height: 14),
                    Choices(
                        "Diet",
                        const {
                          "vegetarian": "Vegetarian",
                          "vegan": "Vegan",
                          "jain": "Jain",
                          "eggetarian": "Eggetarian",
                          "non_vegetarian": "Non-vegetarian"
                        },
                        diet,
                        (v) => update(() => diet = v)),
                    Choices(
                        "Usual meals per day",
                        const {"2": "2", "3": "3", "4": "4", "5": "5+"},
                        meals,
                        (v) => update(() => meals = v)),
                    TextFormField(
                        initialValue: allergies,
                        onChanged: (v) => allergies = v,
                        decoration: const InputDecoration(
                            labelText: "Food allergies (optional)",
                            hintText: "Milk, peanuts, soy…")),
                    const Padding(
                        padding: EdgeInsets.symmetric(vertical: 12),
                        child: Text(
                            "Use commas to separate allergies. Confirm ingredients with the restaurant.")),
                    MintButton(
                        label: "Save preferences",
                        onPressed:
                            diet == null || diet!.isEmpty || meals == null
                                ? null
                                : () => Navigator.pop(ctx, <String, dynamic>{
                                      'dietaryPref': diet,
                                      'meals': int.parse(meals!),
                                      'allergies': allergies
                                          .split(',')
                                          .map((v) => v.trim())
                                          .where((v) => v.isNotEmpty)
                                          .toSet()
                                          .toList(),
                                    }))
                  ]))));
  if (choices == null || !context.mounted) return false;
  await ApiClient.instance.put("/user/food-preferences", choices);
  return true;
}
