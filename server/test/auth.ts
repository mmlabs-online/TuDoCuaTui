// Test-only auth objects (not in the image).
import type { IncomingMessage } from "node:http";
import { toUserId, type UserId } from "../user.js";

export const OWNER_A = toUserId("11111111-1111-4111-8111-111111111111") as UserId;
export const OWNER_B = toUserId("22222222-2222-4222-8222-222222222222") as UserId;
export const OWNER_C = toUserId("33333333-3333-4333-8333-333333333333") as UserId;

export const OWNER_D = toUserId("44444444-4444-4444-8444-444444444444") as UserId;

export function fixedAuth(userId: UserId, email: string | null = null, isAdmin = false) {
  return { authenticate: async () => ({ ok: true as const, userId, email, isAdmin }) };
}

/** `x-test-user: a|b|c` picks the user (default A); `x-test-admin: 1` sets isAdmin. */
export function headerAuth() {
  return {
    authenticate: async (req: IncomingMessage) => ({
      ok: true as const,
      email: null,
      isAdmin: req.headers["x-test-admin"] === "1",
      userId:
        req.headers["x-test-user"] === "b"
          ? OWNER_B
          : req.headers["x-test-user"] === "c"
            ? OWNER_C
            : OWNER_A,
    }),
  };
}
