# ADR 0003: Authentication with Convex Auth & Invite-Code Onboarding

- **Status:** Accepted (Updated 2026-12-13 for `@convex-dev/auth` 2.x)
- **Date:** 2026-12-12

## Context

Roommates need a low-friction way to sign in, recover their account when switching phones, and join their shared flat without introducing unnecessary third-party auth vendors or triggering App Store review complications.

In `@convex-dev/auth` 2.x, email-based sign-in methods (`email-password` and `magic-link`) require configuring Resend and a verified sending domain for email verification links, whereas `username-password` works immediately with zero external dependencies (Argon2id hashing, built-in rate limiting, and password change support).

## Decision

- **Authentication:** Use **Convex Auth (`@convex-dev/auth` 2.x)** with **Username + Password** (`setupUsernamePassword`), storing sessions natively in `expo-secure-store`. Additional methods (such as Email + Password via Resend) can be added side-by-side later via the shared `createUser` union.
- **Flat Onboarding:** Creating a flat generates a **6-character Flat Invite Code** that roommates enter to join the flat (creating a `memberships` record with fair initial `pointsBaseline`).

## Alternatives Considered

- **Email + Password / Magic Link via Resend:** Supports email-based password recovery, but requires a Resend API key and verified sending domain upfront.
- **Clerk + Google/Apple Sign-In:** Polished drop-in UI, but adds an external vendor and requires implementing Sign in with Apple alongside Google OAuth for iOS distribution.
- **Anonymous / Device-Based Auth:** Zero sign-up friction, but fragile when users reinstall the app or switch phones.

## Consequences

- **Positive:** Single-vendor architecture (everything stays inside Convex), zero extra auth or email cost, avoids Apple's third-party OAuth mandate, and works immediately on iOS, Android, and `convex-test`.
- **Negative:** Password recovery requires adding an email method (e.g., Resend) later if a roommate forgets their password.
