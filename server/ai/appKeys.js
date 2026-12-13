// @ts-check
// App-wide shared AI keys (F-706.3, D52).
// Owner-only storage, replacement and testing of one shared key per provider (Claude, Gemini, OpenAI).
// has() is an existence check (no decrypt). Plaintext keys never leave this module except through open() (F-706.4, to the provider adapter): responses
// carry masked hints only, and logs never carry keys or hints.
import { withAppKeys } from "../db.js";
import { ADMIN_AUDIT_ACTIONS, needActor, recordAudit } from "./adminAudit.js";
import { AI_ERROR_STATUS } from "./catalog.js";
import { checkClaudeKey } from "./claude.js";
import { openAppKey, sealAppKey } from "./crypto.js";
import { checkGeminiKey } from "./gemini.js";
import { keyHintOf, maskHint } from "./mask.js";
import { checkOpenAiKey } from "./openai.js";
import { SHARED_TEXT } from "./shared.js";
import { validateApiKeyFormat } from "./validate.js";

export const APP_KEY_PROVIDERS = /** @type {const} */ (["claude", "gemini", "openai"]);
/** @typedef {(typeof APP_KEY_PROVIDERS)[number]} AppKeyProvider */

/** @param {unknown} value @returns {value is AppKeyProvider} */
export function isAppKeyProvider(value) {
  return (
    typeof value === "string" &&
    /** @type {readonly string[]} */ (APP_KEY_PROVIDERS).includes(value)
  );
}

/** @typedef {import("node:crypto").webcrypto.CryptoKey} AiKek */

/**
 * Creates the app-wide shared key manager.
 * @param {{ connect?(): Promise<any> }} pool
 * @param {AiKek} kek
 * @param {{ fetch?: typeof globalThis.fetch }} [opts]
 */
export function createAppKeyStore(pool, kek, { fetch = globalThis.fetch } = {}) {
  return {
    /**
     * Lists all stored app keys with masked hints.
     * @returns {Promise<Array<{ provider: AppKeyProvider, keyHint: string, updatedAt: string }>>}
     */
    async list() {
      return withAppKeys(
        pool,
        async (client) => {
          const res = await client.query(
            "select provider, key_hint, updated_at from ai_app_keys order by provider",
          );
          return res.rows.map(
            /** @param {{ provider: string, key_hint: string, updated_at: Date }} row */
            (row) => ({
              provider: /** @type {AppKeyProvider} */ (row.provider),
              keyHint: maskHint(row.key_hint),
              updatedAt: row.updated_at.toISOString(),
            }),
          );
        },
        { readOnly: true },
      );
    },

    /**
     * Stores or replaces an app key for the given provider.
     * @param {string} provider
     * @param {string} rawKey
     * @param {string} actorUserId the admin acting (audit row, same transaction)
     * @returns {Promise<{ ok: true, keyHint: string } | { ok: false, status: number, code: string }>}
     */
    async put(provider, rawKey, actorUserId) {
      needActor(actorUserId);
      if (!isAppKeyProvider(provider)) {
        return { ok: false, status: 400, code: "invalid_provider" };
      }
      const valid = validateApiKeyFormat(rawKey);
      if (!valid.ok) {
        return { ok: false, status: 400, code: "invalid_key_format" };
      }
      const hint = keyHintOf(valid.key);
      const ciphertext = await sealAppKey(kek, provider, valid.key);
      await withAppKeys(pool, async (client) => {
        await client.query(
          `insert into ai_app_keys (provider, key_ciphertext, key_hint, updated_at)
           values ($1, $2, $3, now())
           on conflict (provider) do update
             set key_ciphertext = excluded.key_ciphertext,
                 key_hint = excluded.key_hint,
                 updated_at = now()`,
          [provider, ciphertext, hint],
        );
        await recordAudit(client, {
          actorUserId,
          action: ADMIN_AUDIT_ACTIONS.AI_KEY_REPLACED,
          newValue: { provider },
        });
      });
      return { ok: true, keyHint: /** @type {string} */ (maskHint(hint)) };
    },

    /**
     * Deletes an app key for the given provider. Idempotent.
     * @param {string} provider
     * @param {string} actorUserId the admin acting (audit row, same transaction, only when a key was deleted)
     * @returns {Promise<{ ok: true } | { ok: false, status: number, code: string }>}
     */
    async delete(provider, actorUserId) {
      needActor(actorUserId);
      if (!isAppKeyProvider(provider)) {
        return { ok: false, status: 400, code: "invalid_provider" };
      }
      await withAppKeys(pool, async (client) => {
        const r = await client.query("delete from ai_app_keys where provider = $1", [provider]);
        if (r.rowCount === 1) {
          await recordAudit(client, {
            actorUserId,
            action: ADMIN_AUDIT_ACTIONS.AI_KEY_DELETED,
            newValue: { provider },
          });
        }
      });
      return { ok: true };
    },

    /**
     * Existence check only (F-706.9): never decrypts. An invalid provider is false without touching the pool.
     * @param {string} provider
     * @returns {Promise<boolean>}
     */
    async has(provider) {
      if (!isAppKeyProvider(provider)) return false;
      return withAppKeys(
        pool,
        async (client) => {
          const res = await client.query("select 1 from ai_app_keys where provider = $1", [
            provider,
          ]);
          return res.rows.length > 0;
        },
        { readOnly: true },
      );
    },

    /**
     * Opens the stored key for a paid call (F-706.4). Server-internal: the plaintext goes to the provider adapter
     * only, never into a response or a log.
     * @param {string} provider
     * @returns {Promise<{ ok: true, key: string } | { ok: false, status: number, code: string }>}
     */
    async open(provider) {
      if (!isAppKeyProvider(provider)) {
        return { ok: false, status: 400, code: "invalid_provider" };
      }
      /** @type {string | null} */
      const ciphertext = await withAppKeys(
        pool,
        async (client) => {
          const res = await client.query(
            "select key_ciphertext from ai_app_keys where provider = $1",
            [provider],
          );
          return res.rows[0]?.key_ciphertext ?? null;
        },
        { readOnly: true },
      );
      if (!ciphertext) return { ok: false, status: 409, code: "not_configured" };
      try {
        return { ok: true, key: await openAppKey(kek, provider, ciphertext) };
      } catch {
        return { ok: false, status: 409, code: "key_unreadable" };
      }
    },

    /**
     * Tests the saved app key with the provider without consuming tokens.
     * @param {string} provider
     * @returns {Promise<{ ok: true } | { ok: false, status: number, code: string }>}
     */
    async test(provider) {
      if (!isAppKeyProvider(provider)) {
        return { ok: false, status: 400, code: "invalid_provider" };
      }
      /** @type {string | null} */
      const ciphertext = await withAppKeys(
        pool,
        async (client) => {
          const res = await client.query(
            "select key_ciphertext from ai_app_keys where provider = $1",
            [provider],
          );
          return res.rows[0]?.key_ciphertext ?? null;
        },
        { readOnly: true },
      );

      if (!ciphertext) {
        return { ok: false, status: 404, code: "not_configured" };
      }

      /** @type {string} */
      let plaintext;
      try {
        plaintext = await openAppKey(kek, provider, ciphertext);
      } catch {
        return { ok: false, status: 409, code: "key_unreadable" };
      }

      /** @type {{ ok: true } | { ok: false, code: string }} */
      let checkResult;
      if (provider === "claude") {
        checkResult = await checkClaudeKey({
          fetch,
          key: plaintext,
          model: "claude-haiku-5-5",
        });
      } else if (provider === "gemini") {
        checkResult = await checkGeminiKey({
          fetch,
          key: plaintext,
          model: SHARED_TEXT.model,
        });
      } else {
        checkResult = await checkOpenAiKey({ fetch, key: plaintext });
      }

      if (!checkResult.ok) {
        const code = checkResult.code;
        const status =
          code in AI_ERROR_STATUS
            ? AI_ERROR_STATUS[/** @type {keyof typeof AI_ERROR_STATUS} */ (code)]
            : 502;
        return { ok: false, status, code };
      }
      return { ok: true };
    },
  };
}
