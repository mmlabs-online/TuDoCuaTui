/** Mirrors APP_KEY_PROVIDERS in server/ai/appKeys.js. */
export const ADMIN_KEY_PROVIDERS = ["claude", "gemini", "openai"] as const;
export type AdminKeyProvider = (typeof ADMIN_KEY_PROVIDERS)[number];

export function isAdminKeyProvider(value: unknown): value is AdminKeyProvider {
  return typeof value === "string" && (ADMIN_KEY_PROVIDERS as readonly string[]).includes(value);
}
