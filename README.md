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


## Optional sponsorship

The public sponsor page is available at `/sponsor` (or directly at `/sponsor.html`). It requires no login and unlocks no paid features. It uses Razorpay Standard Checkout, with Node 22's native fetch and crypto (no additional dependency).

### Local test setup

1. From the backend directory, run `npm ci`. Copy `.env.example` to `.env` if you have not already created a local environment file. Do not overwrite existing environment settings.
2. Add your rotated Razorpay **test** key ID and secret to the ignored backend `.env` file as `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`. Never put the secret in a frontend file or in Git.
3. Set `FRONTEND_ORIGIN=http://localhost:5173`, run the usual local database migrations if needed, and start the API using `npm run dev`.
4. Serve the frontend directory with `python -m http.server 5173`. Visit http://localhost:5173/sponsor.html and select an amount of at least ₹1. The page is visibly labelled test mode when the backend uses a test key.
5. Use Razorpay's documented test payment instruments. Check success, cancellation, payment failure, and verification retry. Confirm the payment in the Razorpay test dashboard. The API reports success only after both HMAC checks and a matching captured, unrefunded payment from Razorpay.
6. Run `npm run typecheck` and `npm test -- src/__tests__/sponsorship.test.ts` from backend. Run `node --test scripts/sponsor.test.cjs` from the repository root.

### Render setup

- Put `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` only in the adaptive-fit-api service's environment. Ensure `FRONTEND_ORIGIN` permits https://fachs.fit and any other intended frontend origins.
- Optionally set the static site's `SPONSOR_CONTACT_EMAIL` to the verified public business email.
- Deploy the API and static site after merging. Configure /sponsor to /sponsor.html before the wildcard rewrite if routes are managed manually.
- Confirm the registered business is eligible to receive voluntary support, enable automatic payment capture in Razorpay, test checkout, and complete Razorpay's go-live checklist before replacing test keys with live keys. A test-mode payment never transfers real money.
- The provider is the payment record of truth for this initial release. There is no new database table, automated reconciliation, webhook or supporter badge. Check payments/refunds in the dashboard; do not issue credits on the basis of browser callbacks. If a payment callback is lost (for example a tab closes before the callback), reconcile using the Razorpay dashboard rather than asking the user to pay again.

### API

- GET /api/sponsor-status: reports configuration and test mode.
- POST /api/create-order: accepts an integer amount in paise (100–10000000) and INR. The server generates a unique receipt, creates the order and returns its ID, amount, currency, public key ID and signed order token.
- POST /api/verify-payment: requires razorpay_order_id, razorpay_payment_id, razorpay_signature, order_token and amount. Verifies the original server-issued order token, HMAC-SHA256 signature and Razorpay's payment status. No success is returned for an invalid signature, amount mismatch or uncaptured/refunded payment.
