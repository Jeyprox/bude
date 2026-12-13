import type {
  SignInWithUsernamePasswordResult,
  SignUpWithUsernamePasswordResult,
} from '@convex-dev/auth/methods/username-password/react';
import type { ChangePasswordResult } from '@convex-dev/auth/methods/username-password/server';
import { ConvexError } from 'convex/values';

export type SignUpUserError = Extract<
  SignUpWithUsernamePasswordResult,
  { status: 'error' }
>['userError'];

export type SignInUserError = Extract<
  SignInWithUsernamePasswordResult,
  { status: 'error' }
>['userError'];

export type ChangePasswordUserError = Extract<
  ChangePasswordResult,
  { success: false }
>['userError'];

export function formatSignUpError(userError: SignUpUserError): string {
  switch (userError.error) {
    case 'USERNAME_TAKEN':
      return 'That username is already taken.';
    case 'USERNAME_TOO_SHORT':
      return `Username must be at least ${userError.minimumLength} characters.`;
    case 'USERNAME_TOO_LONG':
      return `Username must be at most ${userError.maximumLength} characters.`;
    case 'USERNAME_HAS_SURROUNDING_WHITESPACE':
      return "Username can't start or end with spaces.";
    case 'USERNAME_HAS_INVALID_CHARACTERS':
      return 'Username contains characters that are not allowed.';
    case 'PASSWORD_TOO_SHORT':
      return `Password must be at least ${userError.minimumLength} characters.`;
    case 'PASSWORD_TOO_LONG':
      return `Password must be at most ${userError.maximumLength} characters.`;
    case 'PASSWORD_HAS_SURROUNDING_WHITESPACE':
      return "Password can't start or end with spaces.";
    case 'PASSWORD_TOO_COMMON':
      return 'That password is too common. Please choose a stronger one.';
    case 'OTHER_ERROR':
      return 'Could not create account. Please try again.';
    default: {
      const exhaustive: never = userError;
      return `Sign-up failed: ${JSON.stringify(exhaustive)}`;
    }
  }
}

export function formatSignInError(userError: SignInUserError): string {
  switch (userError.error) {
    case 'USER_NOT_FOUND':
      return 'No account exists with that username.';
    case 'INVALID_CREDENTIALS':
      return 'Incorrect username or password.';
    case 'PASSWORD_TOO_SHORT':
      return `Password must be at least ${userError.minimumLength} characters.`;
    case 'PASSWORD_TOO_LONG':
      return `Password must be at most ${userError.maximumLength} characters.`;
    case 'PASSWORD_HAS_SURROUNDING_WHITESPACE':
      return "Password can't start or end with spaces.";
    case 'RATE_LIMITED':
      return `Too many attempts. Try again in ${Math.ceil(userError.retryAfterMs / 1000)}s.`;
    case 'OTHER_ERROR':
      return 'Could not sign in. Please try again.';
    default: {
      const exhaustive: never = userError;
      return `Sign-in failed: ${JSON.stringify(exhaustive)}`;
    }
  }
}

export function formatChangePasswordError(userError: ChangePasswordUserError): string {
  switch (userError.error) {
    case 'INVALID_CREDENTIALS':
      return 'Your current password is incorrect.';
    case 'RATE_LIMITED':
      return `Too many attempts. Try again in ${Math.ceil(userError.retryAfterMs / 1000)}s.`;
    case 'PASSWORD_TOO_SHORT':
      return `New password must be at least ${userError.minimumLength} characters.`;
    case 'PASSWORD_TOO_LONG':
      return `New password must be at most ${userError.maximumLength} characters.`;
    case 'PASSWORD_HAS_SURROUNDING_WHITESPACE':
      return "New password can't start or end with spaces.";
    case 'PASSWORD_TOO_COMMON':
      return 'That password is too common. Please choose a stronger one.';
    case 'NOT_LOGGED_IN':
      return 'Your session ended. Please sign in again.';
    default: {
      const exhaustive: never = userError;
      return `Password change failed: ${JSON.stringify(exhaustive)}`;
    }
  }
}

export function extractConvexErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ConvexError) {
    const data = error.data as { message?: unknown } | string | null | undefined;
    if (typeof data === 'string') {
      return data;
    }
    if (data && typeof data.message === 'string') {
      return data.message;
    }
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}
