import 'package:flutter/material.dart';
import '../theme/app_theme.dart';
import 'today_screen.dart';
import 'workout_screen.dart';
import 'diet_screen.dart';
import 'gym_screen.dart';
import '../api/api_client.dart';
import '../posthog/posthog.dart';
import 'auth_screen.dart';

class HomeShell extends StatefulWidget {
  const HomeShell({super.key});
  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  static const _workoutTab = 1;
  static const _gymTab = 3;
  int _index = 0;
  int _tabRequest = 0;
  bool _openedWorkout = false;

  List<Widget> get _screens => [
    const TodayScreen(),
    if (_openedWorkout) const WorkoutScreen() else const SizedBox.shrink(),
    const DietScreen(),
    const GymScreen(),
  ];

  Future<void> _selectTab(int tab) async {
    final request = ++_tabRequest;
    if (tab == _workoutTab) {
      try {
        final status = await ApiClient.instance.get("/gym/today");
        if (!mounted || request != _tabRequest) return;
        if (status is! Map || status["checkedIn"] != true) {
          tab = _gymTab;
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text("Check in to build today's workout.")),
          );
        }
      } catch (_) {
        if (!mounted || request != _tabRequest) return;
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text("Couldn't verify today's attendance. Try again.")),
        );
        return;
      }
    }
    setState(() {
      _index = tab;
      if (tab == _workoutTab) _openedWorkout = true;
    });
  }

  final _items = const [
    (icon: Icons.home_rounded, label: "Today"),
    (icon: Icons.fitness_center_rounded, label: "Workout"),
    (icon: Icons.restaurant_rounded, label: "Diet"),
    (icon: Icons.badge_rounded, label: "Gym"),
  ];

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(actions: [IconButton(icon: const Icon(Icons.logout), tooltip: "Log out", onPressed: () async { await ApiClient.instance.logout(); resetPostHog(); if (!context.mounted) return; Navigator.of(context).pushAndRemoveUntil(MaterialPageRoute(builder: (_) => const AuthScreen()), (_) => false); })]),
      body: SafeArea(child: IndexedStack(index: _index, children: _screens)),
      bottomNavigationBar: SafeArea(
        child: Container(
          decoration: const BoxDecoration(
            color: AppColors.bg,
            border: Border(top: BorderSide(color: AppColors.border)),
          ),
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceAround,
            children: List.generate(_items.length, (i) {
              final active = i == _index;
              final item = _items[i];
              return GestureDetector(
                onTap: () => _selectTab(i),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      width: 36,
                      height: 36,
                      decoration: BoxDecoration(
                        color: active ? AppColors.mint : Colors.transparent,
                        shape: BoxShape.circle,
                      ),
                      child: Icon(item.icon, size: 20, color: AppColors.ink),
                    ),
                    const SizedBox(height: 2),
                    Text(item.label, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: active ? AppColors.ink : AppColors.muted)),
                  ],
                ),
              );
            }),
          ),
        ),
      ),
    );
  }
}
