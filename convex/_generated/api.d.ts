/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as chores from "../chores.js";
import type * as crons from "../crons.js";
import type * as currency from "../currency.js";
import type * as finances from "../finances.js";
import type * as flats from "../flats.js";
import type * as health from "../health.js";
import type * as http from "../http.js";
import type * as model_auth from "../model/auth.js";
import type * as notifications from "../notifications.js";
import type * as pinboard from "../pinboard.js";
import type * as shopping from "../shopping.js";
import type * as users from "../users.js";
import type * as webhooks from "../webhooks.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  chores: typeof chores;
  crons: typeof crons;
  currency: typeof currency;
  finances: typeof finances;
  flats: typeof flats;
  health: typeof health;
  http: typeof http;
  "model/auth": typeof model_auth;
  notifications: typeof notifications;
  pinboard: typeof pinboard;
  shopping: typeof shopping;
  users: typeof users;
  webhooks: typeof webhooks;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
};
