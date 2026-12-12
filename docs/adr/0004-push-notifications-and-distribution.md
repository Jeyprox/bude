# ADR 0004: Push Notifications & EAS Build Distribution

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

Chore reminders, manual nudges, and expense updates are core to keeping a shared flat in sync. Because the initial audience is our own flat and friends on mixed iOS and Android devices, we need a reliable way to deliver both push notifications and app builds without full public App Store / Play Store launch overhead.

## Decision

- **Push Notifications (MVP):** Use **Expo Push Notifications** (`expo-notifications`) triggered from **Convex scheduled actions and crons** for:
  1. Overdue chore reminders
  2. Manual chore nudges
  3. New expenses and settlement notifications
- **Token Hygiene:** Store push tokens per device and prune tokens when Expo Push receipts return `DeviceNotRegistered`.
- **Distribution:** Use **EAS Build** to distribute:
  - **iOS:** TestFlight
  - **Android:** Direct APK installs via EAS internal distribution

## Alternatives Considered

- **Skip Push Notifications in MVP:** Simpler setup (compatible with Expo Go), but weakens chore accountability and expense awareness.
- **Full App Store & Play Store Release Day 1:** Unnecessary review and store-listing overhead for a private/friends-first MVP.

## Consequences

- **Positive:** Real native push alerts from day one across both platforms; fast iteration for flatmates.
- **Negative:** Requires an Apple Developer membership ($99/year) for TestFlight and requires using Expo Development Builds rather than Expo Go during development.
