// @ts-check
// All SQL for ai_settings (one row per user, primary key user_id; D33). Values only ever travel as $n parameters.
import { withUser } from "../db.js";
import { toUserId } from "../user.js";

/** @typedef {{ query(text: string, values?: unknown[]): Promise<any>, connect?(): Promise<any> }} Pool */
/** @typedef {{ provider: string, model: string, keyHint: string | null, hasKey: boolean, updatedAt: string }} AiSettingsRow */
/**
 * @typedef {{
 *   get(userId: string): Promise<AiSettingsRow | null>,
 *   save(userId: string, input: { provider: string, model: string }): Promise<AiSettingsRow>,
 *   clearKey(userId: string): Promise<AiSettingsRow | null>,
 * }} AiStore
 */

const COLUMNS = "provider, model, key_hint, updated_at";

/** @param {Record<string, any>} r @returns {AiSettingsRow} */
function toRow(r) {
  return {
    provider: r.provider,
    model: r.model,
    keyHint: r.key_hint,
    hasKey: r.key_hint !== null,
    updatedAt: r.updated_at.toISOString(),
  };
}

/** @param {string} userId */
function need(userId) {
  if (typeof userId !== "string" || toUserId(userId) !== userId) throw new Error("userId required");
}

/** @param {Pool} pool @returns {AiStore} */
export function createAiStore(pool) {
  return {
    async get(userId) {
      need(userId);
      const r = await withUser(
        pool,
        userId,
        (c) => c.query(`select ${COLUMNS} from ai_settings where user_id = $1`, [userId]),
        { readOnly: true },
      );
      return r.rows[0] ? toRow(r.rows[0]) : null;
    },

    async save(userId, { provider, model }) {
      need(userId);
      const r = await withUser(pool, userId, (c) =>
        c.query(
          `insert into ai_settings (user_id, provider, model) values ($1, $2, $3)
           on conflict (user_id) do update set provider = excluded.provider, model = excluded.model
           returning ${COLUMNS}`,
          [userId, provider, model],
        ),
      );
      return toRow(r.rows[0]);
    },

    async clearKey(userId) {
      need(userId);
      const r = await withUser(pool, userId, (c) =>
        c.query(
          `update ai_settings set key_ciphertext = null, key_hint = null, key_updated_at = null
           where user_id = $1 returning ${COLUMNS}`,
          [userId],
        ),
      );
      return r.rows[0] ? toRow(r.rows[0]) : null;
    },
  };
}
