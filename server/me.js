// @ts-check
// GET /api/auth/me body (T-028.4): the verified token identity; `/me` also records the account row (D61, server/accounts.js).

/** @param {string | null | undefined} userId @param {string | null | undefined} ownerSub */
export function isOwner(userId, ownerSub) {
  return ownerSub !== null && ownerSub !== undefined && userId === ownerSub;
}

/**
 * Admin console access: the owner, or an account whose token carries tudocuatui:admin (D60).
 * Grants no rate-limit, quota or spend-cap exemption (D38, D53, D61).
 * @param {string | null | undefined} userId @param {string | null | undefined} ownerSub @param {unknown} isAdmin
 */
export function canAdmin(userId, ownerSub, isAdmin) {
  return isOwner(userId, ownerSub) || isAdmin === true;
}

/**
 * @param {string | null | undefined} userId @param {string | null | undefined} ownerSub @param {unknown} isAdmin
 * @returns {"owner" | "admin" | "user"}
 */
export function roleOf(userId, ownerSub, isAdmin) {
  if (isOwner(userId, ownerSub)) return "owner";
  return isAdmin === true ? "admin" : "user";
}

/** Admin routes that stay owner-only (OQ-36, D61): "<METHOD> <route template>". */
export const OWNER_ONLY_ROUTES = Object.freeze([
  "PUT /api/admin/ai-keys/:provider",
  "DELETE /api/admin/ai-keys/:provider",
]);

/** @param {string} route @param {string} method */
export function isOwnerOnlyRoute(route, method) {
  return OWNER_ONLY_ROUTES.includes(`${method} ${route}`);
}

/**
 * @param {{ userId: import("./user.js").UserId, email: string | null, ownerSub: import("./user.js").UserId | null, isAdmin?: boolean }} p
 * @returns {{ id: string, email: string | null, role: "owner" | "admin" | "user" }}
 */
export function meBody({ userId, email, ownerSub, isAdmin }) {
  return { id: userId, email, role: roleOf(userId, ownerSub, isAdmin) };
}
