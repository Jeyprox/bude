# ADR 0003: Authentication with Convex Auth & Invite-Code Onboarding

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

Roommates need a low-friction way to sign in, recover their account when switching phones, and join their shared flat without introducing unnecessary third-party auth vendors or triggering App Store review complications.

## Decision

- **Authentication:** Use **Convex Auth** with **Email OTP / Password**.
- **Flat Onboarding:** Creating a flat generates a **6-character Flat Invite Code** that roommates enter to join the flat (creating a `memberships` record).

## Alternatives Considered

- **Clerk + Google/Apple Sign-In:** Polished drop-in UI, but adds an external vendor and requires implementing Sign in with Apple alongside Google OAuth for iOS distribution.
- **Anonymous / Device-Based Auth:** Zero sign-up friction, but fragile when users reinstall the app or switch phones.

## Consequences

- **Positive:** Single-vendor architecture (everything stays inside Convex), zero extra auth cost, avoids Apple's third-party OAuth mandate, and supports clean account recovery.
- **Negative:** Requires building simple native sign-in/OTP screens and configuring an email provider (e.g., Resend) for Email OTP delivery.
