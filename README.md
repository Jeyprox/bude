<p align="center">
  <img src="assets/icon.svg" width="76" height="76" alt="bude icon" />
</p>

<h1 align="center">bude</h1>

<p align="center">
  An open-source, native mobile app for shared flats & roommates — groceries, chores, shared finances, and pinboard in one place. No ads, no paywalls.
</p>

---

## Features

- **Shopping List**
  - Real-time shared list grouped by supermarket aisle with bilingual (EN/DE) auto-categorization, smart quantity/store parsing (`2x Oat milk @REWE`), and a 120+ item starter catalog.
  - Offline queue with MMKV cache hydration and automatic sync when back online.
  - One-tap **"Going shopping"** broadcast to roommates and inline **Checkout → Expense** flow.
- **Chores & Fairness**
  - Recurring, anytime, and one-off chores with smart rotation, vacation/away mode, and 1-day swipe snooze.
  - Rolling 30-day or all-time fairness balance, **Who does what** per-chore breakdown, and 24-hour completion undo.
- **Shared Finances**
  - Equal, exact, shares, and percentage splits — plus reusable **split presets** (e.g. room m² ratios).
  - Multi-currency expense entry with daily ECB exchange rates (Frankfurter v2), inline math calculator (`12.50 + 4.20`), receipt photo attachments, and CSV ledger export.
  - Simplified or pairwise debt settlements, PayPal.me deep links, and flexible recurring bills (weekly, biweekly, monthly, quarterly, yearly).
- **Pinboard & Automations**
  - Shared household notes, Wi-Fi/house info, and pinned announcements.
  - Built-in **webhook API** (`POST /api/v1/shopping`, `POST /api/v1/chores/complete`) with bearer-token auth for Apple Shortcuts, Siri, and Home Assistant.
- **Native-First UI**
  - Native tab bar, native headers & search, iOS Liquid Glass controls & sheets, Android Material/Jetpack Compose bottom sheets, haptics, and light/dark themes.

## Tech Stack

- **Mobile:** [Expo](https://expo.dev) (SDK 58), [React Native](https://reactnative.dev) (0.88), [Expo Router](https://docs.expo.dev/router/introduction/), [`@expo/ui`](https://docs.expo.dev/versions/latest/sdk/ui/), [Uniwind](https://uniwind.dev) (Tailwind v4), [Reanimated](https://docs.swmansion.com/react-native-reanimated/), [MMKV](https://github.com/mrousavy/react-native-mmkv)
- **Backend:** [Convex](https://convex.dev) (realtime database, server functions, crons, file storage, HTTP webhooks, `@convex-dev/auth`)
- **Tooling:** TypeScript, [Vitest](https://vitest.dev) + `convex-test`, [Oxlint](https://oxc.rs), [Oxfmt](https://oxc.rs)

## Getting Started

### Prerequisites

- Node.js 22+ and [pnpm](https://pnpm.io)
- A free [Convex](https://convex.dev) account
- Xcode (for iOS Simulator) and/or Android Studio (for Android Emulator), or a physical device with an Expo dev client

### 1. Install dependencies

```bash
pnpm install
```

### 2. Start Convex (backend & env)

```bash
pnpm convex:dev
```

This initializes your Convex dev deployment, pushes the schema and functions, and populates `.env.local` with `EXPO_PUBLIC_CONVEX_URL` (see [.env.example](.env.example)).

### 3. Run the app

Because the app uses native modules (`expo-glass-effect`, `expo-image-picker`, `react-native-mmkv`, `@expo/ui`), run it with a development build rather than Expo Go:

```bash
# Build & launch on iOS Simulator
pnpm ios

# Build & launch on Android Emulator
pnpm android

# Or start Metro once your dev client is installed
pnpm start
```

## Scripts

| Command           | Description                                                |
| ----------------- | ---------------------------------------------------------- |
| `pnpm start`      | Start the Expo Metro dev server                            |
| `pnpm convex:dev` | Run Convex dev sync                                        |
| `pnpm check`      | Run formatting, lint, typecheck, and all tests in parallel |
| `pnpm test:run`   | Run Vitest unit & `convex-test` backend tests              |
| `pnpm format`     | Format codebase with Oxfmt                                 |
| `pnpm lint`       | Lint codebase with Oxlint                                  |
| `pnpm typecheck`  | Typecheck with `tsrs`                                      |

## License

[MIT](LICENSE)
