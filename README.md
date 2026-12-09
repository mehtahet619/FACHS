# FACHS

**Your personal fitness companion for smarter workouts, better food choices, and consistent progress.**

FACHS brings workout planning, gym insights, nutrition tracking, and fitness progress together in one place. It helps you make informed decisions based on your goals, your available equipment, and your daily activity.

## What FACHS does

### Personalized workouts
- Creates workout plans around your fitness goal, training split, available gym days, and session time.
- Recommends exercises that match the equipment available to you.
- Suggests alternative exercises when a machine or piece of equipment is unavailable.
- Helps you follow your workout plan and keep track of completed exercises and sets.
- Supports progressive training by using your workout history to guide future sessions.

### Gym and equipment scanning
- Scans gym equipment and identifies supported machines and equipment.
- Suggests exercises that can be performed with the equipment found in your gym.
- Provides a separate crowd-analysis experience to help you understand how busy the gym appears.
- Keeps equipment recognition and crowd analysis as distinct tools within the Gym Scan experience.

### Food and nutrition
- Tracks the food you eat and your daily calorie and macronutrient intake.
- Lets you look up food, scan packaged-food barcodes, and enter nutrition details manually.
- Explains how a serving fits your daily calorie, protein, carbohydrate, fat, and fibre intake.
- Adapts nutrition guidance to your selected goal, including weight loss, weight gain, and body recomposition.
- Suggests what you could eat next to help balance your daily intake.
- Gives nutrition scores and health information as guidance, not restrictions. You remain free to choose and log any food.

### Food discovery
- Helps you explore food options around you.
- Shows available food information and nutrition details where provided.
- Highlights options that may better support your nutrition goals without hiding other choices.

### Daily progress
- Brings your daily fitness activity and progress into one dashboard.
- Helps you stay aware of your workout consistency and monthly activity.
- Tracks completed workouts and progress towards your activity goals.

### Gym check-in
- Lets you mark your gym attendance.
- Supports QR-based and manual check-in.
- Helps prevent duplicate check-ins on the same day.

### Grow Your Impact
- Turns workout consistency into progress through a virtual growth journey.
- Shows growth stages based on qualifying completed workouts.
- Lets you choose a virtual tree as a representation of your commitment.
- Clearly distinguishes virtual progress from real-world planting.

## Built around your choices

FACHS is designed to guide, not control. Your workout recommendations can adapt when equipment is unavailable, and nutrition insights help you understand your choices without restricting them. You stay in control of your training, food, and fitness journey.

---

**FACHS: Train smarter. Eat mindfully. Stay consistent.**


## Optional sponsorship (PayU India Payment Links)

The /sponsor page creates a single-use, fixed-amount PayU payment link via OAuth2. The backend uses PAYU_CLIENT_ID, PAYU_CLIENT_SECRET, PAYU_MERCHANT_ID, PAYU_MODE (test or live) and PAYU_SUPPORT_APPROVED (true only after approval for voluntary support). No merchant salt is needed. Store secrets only in the backend environment.

POST /api/payu/start accepts integer paise and creates a PayU invoice in rupees. The browser saves its signed reference in sessionStorage and redirects to the PayU payment link. The return URL is https://fachs.fit/sponsor?payu_return=1; it must be whitelisted with PayU if required. POST /api/payu/verify checks the signed reference and queries the OAuth-authenticated Fetch Payment Link API for matching invoice, amount, paid status and collected amount. An unconfirmed payment can be reopened via the same link, or verification retried. If a reference is lost, reconcile via the PayU dashboard. No webhook or payment ledger is introduced. Historical payments remain in their original provider dashboard. Run backend typecheck, lint, tests and node --test scripts/sponsor.test.cjs before release.
