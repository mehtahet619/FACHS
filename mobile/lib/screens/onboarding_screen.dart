import 'package:flutter/material.dart';
import '../api/api_client.dart';
import '../posthog/posthog.dart';
import '../theme/app_theme.dart';
import 'home_shell.dart';
import 'training_choices.dart';

class OnboardingScreen extends StatefulWidget {
  final String name;
  final Map<String, dynamic>? profile;
  const OnboardingScreen({super.key, this.name = '', this.profile});

  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends State<OnboardingScreen> {
  final _scroll = ScrollController();
  final _fields = <String, TextEditingController>{};
  final _single = <String, String?>{};
  final _multi = <String, Set<String>>{};
  bool _saving = false;
  int _step = 0;
  String? _error;

  static const _goals = {
    'muscle_gain': ('Build muscle', Icons.fitness_center),
    'strength': ('Get stronger', Icons.bolt_outlined),
    'fat_loss': ('Lose fat', Icons.local_fire_department_outlined),
    'body_recomposition': ('Lose fat & build muscle', Icons.sync),
    'endurance': ('Build endurance', Icons.speed),
    'general_fitness': ('Stay fit', Icons.monitor_heart_outlined),
  };
  static const _titles = [
    'What’s your main goal?',
    'A little about you',
    'Find your pace',
    'What feels comfortable?'
  ];
  static const _hints = [
    'Pick what matters most to you.',
    'Measurements help estimate nutrition targets. You choose which movements to skip.',
    'We’ll use this to set your starting effort.',
    'Open only what matters to you. You can edit these choices anytime.'
  ];

  @override
  void initState() {
    super.initState();
    final p = widget.profile ?? {};
    final pref = p['preferences'] as Map? ?? {};
    final initial = {
      'name': p['name'] ?? widget.name,
      'age': p['age'],
      'heightCm': p['heightCm'],
      'weightKg': p['weightKg'],
      'targetWeightKg': pref['targetWeightKg'],
      'daysPerWeek': p['daysPerWeek'] ?? 3,
      'sessionMinutes': p['sessionMinutes'] ?? 60,
      'dailyBudget': p['dailyBudget'],
    };
    initial.forEach((key, value) =>
        _fields[key] = TextEditingController(text: value?.toString() ?? ''));
    _single.addAll({
      'primaryGoal': p['primaryGoal'],
      'gender': p['gender'],
      'challenge': pref['challenge'] ?? 'auto',
      'activity': pref['activity'],
      'experience': pref['experience'],
      'floor': pref['floor'] ?? 'any',
      'variety': pref['variety'] ?? 'any'
    });
    for (final key in ['avoid', 'protect', 'restrictions', 'equipment']) {
      _multi[key] = Set<String>.from(pref[key] ?? []);
    }
  }

  @override
  void dispose() {
    for (final c in _fields.values) {
      c.dispose();
    }
    _scroll.dispose();
    super.dispose();
  }

  Widget _field(String key, String label) => Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: TextField(
          controller: _fields[key],
          keyboardType: key == 'name'
              ? TextInputType.name
              : const TextInputType.numberWithOptions(decimal: true),
          decoration: InputDecoration(labelText: label)));
  Widget _pair(Widget left, Widget right) => Row(children: [
        Expanded(child: left),
        const SizedBox(width: 10),
        Expanded(child: right)
      ]);
  Widget _choose(String key, String title, Map<String, String> options) =>
      Choices(
          title,
          options,
          _multi[key] ?? _single[key],
          (value) => setState(() {
                _error = null;
                final set = _multi[key];
                if (set == null) {
                  _single[key] = value;
                } else if (!set.add(value)) {
                  set.remove(value);
                }
              }));
  Widget _expand(String title, List<Widget> children) => ExpansionTile(
      key: PageStorageKey(title),
      title: Text(title,
          style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
      tilePadding: EdgeInsets.zero,
      expandedCrossAxisAlignment: CrossAxisAlignment.start,
      children: children);

  List<Widget> _content() {
    switch (_step) {
      case 0:
        return [
          Wrap(spacing: 10, runSpacing: 10, children: [
            for (final g in _goals.entries)
              Semantics(
                  selected: g.key == _single['primaryGoal'],
                  button: true,
                  child: Material(
                      color: g.key == _single['primaryGoal']
                          ? AppColors.mint
                          : AppColors.card,
                      shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(16),
                          side: const BorderSide(color: AppColors.border)),
                      child: InkWell(
                          borderRadius: BorderRadius.circular(16),
                          onTap: () => setState(() {
                                _single['primaryGoal'] = g.key;
                                _error = null;
                              }),
                          child: Container(
                              width:
                                  (MediaQuery.sizeOf(context).width - 50) / 2,
                              padding: const EdgeInsets.all(16),
                              child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Icon(g.value.$2, color: AppColors.ink),
                                    const SizedBox(height: 16),
                                    Text(g.value.$1,
                                        style: const TextStyle(
                                            fontWeight: FontWeight.bold)),
                                  ])))))
          ])
        ];
      case 1:
        return [
          if (widget.profile != null || widget.name.trim().isEmpty)
            _field('name', 'Name'),
          _choose('gender', 'Gender', const {
            'female': 'Female',
            'male': 'Male',
            'non_binary': 'Non-binary',
            'other': 'Other',
            'prefer_not_to_say': 'Prefer not to say'
          }),
          _pair(_field('age', 'Age'), _field('heightCm', 'Height (cm)')),
          _pair(_field('weightKg', 'Weight (kg)'),
              _field('targetWeightKg', 'Target kg (optional)')),
        ];
      case 2:
        return [
          _choose('activity', 'How active are you outside the gym?', const {
            'sedentary': 'Mostly sitting',
            'light': 'Lightly active',
            'moderate': 'Often moving',
            'very_active': 'Very active'
          }),
          _choose('experience', 'How long have you been training?', const {
            'new': 'Just starting',
            'under_3m': 'Under 3 months',
            '3_6m': '3–6 months',
            '6_12m': '6–12 months',
            '1_3y': '1–3 years',
            '3y_plus': '3+ years'
          }),
          _choose('challenge', 'How hard should workouts feel?', const {
            'easy': 'Easy',
            'moderate': 'Moderate',
            'challenging': 'Challenging',
            'auto': 'Let FACHS decide'
          }),
        ];
      default:
        return [
          _expand('Areas to protect', [
            _choose('protect', 'Where do you need extra care?', const {
              'knees': 'Knees',
              'shoulders': 'Shoulders',
              'lower_back': 'Lower back',
              'neck': 'Neck',
              'wrists': 'Wrists',
              'elbows': 'Elbows',
              'hips': 'Hips',
              'ankles': 'Ankles'
            })
          ]),
          _expand('Movements to leave out', [
            _choose('avoid', 'Choose any you’d rather skip', const {
              'jumping': 'Jumping',
              'running': 'Running',
              'deep_squats': 'Deep squats',
              'overhead': 'Overhead lifts',
              'heavy': 'Heavy lifting',
              'hip_thrusts': 'Hip thrusts & bridges',
              'hip_machines': 'Hip abduction / adduction',
              'lunges': 'Lunges',
              'prone': 'Face-down positions',
              'deadlifts': 'Deadlifts',
              'bending': 'Bending forward',
              'kneeling': 'Kneeling'
            })
          ]),
          _expand('Professional restrictions', [
            _choose('restrictions', 'Which limits were you given?', const {
              'low_impact': 'Low impact only',
              'light_load': 'Light loads only',
              'no_twisting': 'No twisting',
              'no_spinal_load': 'No spinal loading',
              'no_overhead': 'No overhead lifts',
              'hold': 'Other or pause training'
            }),
            const Text(
                'Follow your clinician’s guidance. If a restriction isn’t listed, choose Other to pause generation until you update it.')
          ]),
          _expand('Equipment & preferences (optional)', [
            _choose('equipment',
                'Only use these types, or leave blank for any', const {
              'machines': 'Machines',
              'dumbbells': 'Dumbbells',
              'barbells': 'Barbells',
              'cables': 'Cables',
              'kettlebells': 'Kettlebells',
              'bodyweight': 'Bodyweight',
              'bands': 'Bands'
            }),
            _choose('floor', 'Comfortable with floor exercises?', const {
              'yes': 'Yes',
              'sometimes': 'Sometimes',
              'no': 'No',
              'any': 'No preference'
            }),
            _choose('variety', 'Exercise variety', const {
              'familiar': 'Familiar',
              'balanced': 'Balanced',
              'new': 'More variety',
              'any': 'No preference'
            })
          ]),
          _expand('Schedule & budget (optional)', [
            _pair(_field('daysPerWeek', 'Days per week'),
                _field('sessionMinutes', 'Session (min)')),
            _field('dailyBudget', 'Daily food budget (₹)')
          ]),
        ];
    }
  }

  void _showStep(int step) {
    FocusScope.of(context).unfocus();
    setState(() {
      _step = step;
      _error = null;
    });
    _scroll.jumpTo(0);
  }

  Future<void> _advance() async {
    if (_saving) return;
    String input(String key) => _fields[key]!.text.trim();
    double? number(String key) => double.tryParse(input(key));
    bool valid(String key, num max, {int min = 1, bool integer = false}) {
      final n = integer ? int.tryParse(input(key)) : number(key);
      return n != null && n >= min && n <= max;
    }

    String? error;
    if (_step == 0 && _single['primaryGoal'] == null) {
      error = 'Pick a goal to continue.';
    }
    if (_step == 1 &&
        (_single['gender'] == null ||
            input('name').isEmpty ||
            !valid('age', 120, integer: true) ||
            !valid('heightCm', 300) ||
            !valid('weightKg', 700) ||
            input('targetWeightKg').isNotEmpty &&
                !valid('targetWeightKg', 700))) {
      error = 'Choose a gender option and check your measurements.';
    }
    if (_step == 2 &&
        (_single['experience'] == null || _single['activity'] == null)) {
      error = 'Choose your activity and experience.';
    }
    if (_step == 3 &&
        (!valid('daysPerWeek', 7, integer: true) ||
            !valid('sessionMinutes', 180, min: 15, integer: true) ||
            input('dailyBudget').isNotEmpty &&
                !valid('dailyBudget', double.maxFinite, min: 0))) {
      error = 'Check your schedule (1–7 days, 15–180 minutes) and budget.';
    }
    if (error != null) {
      setState(() => _error = error);
      return;
    }
    if (_step < 3) {
      _showStep(_step + 1);
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    final experience = _single['experience'];
    try {
      await ApiClient.instance.put('/user/profile', {
        'name': input('name'),
        'gender': _single['gender'],
        'age': int.parse(input('age')),
        'heightCm': number('heightCm'),
        'weightKg': number('weightKg'),
        'primaryGoal': _single['primaryGoal'],
        'fitnessLevel': ['new', 'under_3m', '3_6m'].contains(experience)
            ? 'beginner'
            : experience == '3y_plus'
                ? 'advanced'
                : 'intermediate',
        'daysPerWeek': int.parse(input('daysPerWeek')),
        'sessionMinutes': int.parse(input('sessionMinutes')),
        'dailyBudget': number('dailyBudget') ?? 0,
        'preferences': {
          'targetWeightKg': number('targetWeightKg'),
          'experience': experience,
          'activity': _single['activity'],
          'challenge': _single['challenge'],
          for (final field in ['variety', 'floor'])
            if (_single[field] != 'any') field: _single[field],
          for (final e in _multi.entries) e.key: e.value.toList()
        }
      });
      if (!mounted) return;
      if (widget.profile != null) {
        Navigator.pop(context, true);
        return;
      }
      capturePostHogEvent('onboarding_completed');
      Navigator.of(context).pushReplacement(
          MaterialPageRoute(builder: (_) => const HomeShell()));
    } catch (e) {
      if (mounted) {
        setState(() => _error =
            e is ApiException ? e.message : 'Couldn’t save. Please try again.');
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(title: Text('FACHS   ·   ${_step + 1} / 4')),
      body: SafeArea(
          child: Column(children: [
        LinearProgressIndicator(
            value: (_step + 1) / 4, color: AppColors.mintStrong),
        Expanded(
            child: ListView(
                controller: _scroll,
                padding: const EdgeInsets.all(20),
                children: [
              Text(_titles[_step],
                  style: Theme.of(context).textTheme.headlineMedium),
              const SizedBox(height: 8),
              Text(_hints[_step]),
              const SizedBox(height: 22),
              ..._content(),
            ])),
        if (_error != null) InfoBanner.error(_error!),
        Padding(
            padding: const EdgeInsets.all(16),
            child: Row(children: [
              if (_step > 0)
                IconButton(
                    tooltip: 'Previous step',
                    onPressed: _saving ? null : () => _showStep(_step - 1),
                    icon: const Icon(Icons.arrow_back)),
              Expanded(
                  child: MintButton(
                      label: _step < 3
                          ? 'Continue'
                          : widget.profile == null
                              ? 'Start using FACHS'
                              : 'Save changes',
                      loading: _saving,
                      onPressed: _advance))
            ]))
      ])));
}
