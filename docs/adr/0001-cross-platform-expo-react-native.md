# ADR 0001: Cross-Platform Mobile Client with React Native & Expo

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

**shäred** is a rebuild of Flatastic aimed initially at our own flat and friends, where roommates use a mix of iOS and Android devices. We want a genuinely native mobile feel (native navigation chrome, smooth gestures, iOS Liquid Glass UI support) without doubling engineering effort across two separate native codebases.

## Decision

We will build the mobile client with **React Native + Expo** (TypeScript):

- **Navigation:** **Expo Router** with `NativeTabs` for native iOS (including Liquid Glass tab bar) and Android navigation primitives.
- **Styling:** **Uniwind** (Tailwind v4 bindings for React Native).
- **Interactions:** `react-native-gesture-handler`, `react-native-reanimated`, and `expo-glass-effect` where platform-appropriate.

## Alternatives Considered

- **True Native (Swift + Kotlin):** Best OS integration, but doubles development and maintenance effort for a small/solo project.
- **Flutter:** Strong cross-platform performance, but uses Dart and loses end-to-end TypeScript type sharing with Convex.
- **PWA / Mobile Web:** Fastest distribution without app stores, but inferior push notification reliability, gesture feel, and offline UX.

## Consequences

- **Positive:** Single TypeScript codebase for iOS and Android; shared types directly from Convex backend; native tabs and gestures preserve a first-class mobile feel.
- **Negative:** Requires Expo Development Builds (via EAS Build) rather than Expo Go once native modules like push notifications and MMKV are added.
