// @ts-check
// Migration runner (D24/D25). Never logs the connection string, config or whole error objects.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { toUserId } from "./user.js";

const LOCK_KEY = "7410512012";
const FILENAME_RE = /^(\d{14})_([a-z0-9_]+)\.sql$/;

export class MigrationError extends Error {
  /**
   * @param {string} message
   * @param {number} [exitCode] 1 = runtime failure, 2 = configuration error
   * @param {string} [code] database error code, if any
   */
  constructor(message, exitCode = 1, code) {
    super(message);
    this.name = "MigrationError";
    this.exitCode = exitCode;
    this.code = code;
  }
}

/**
 * @param {string} version
 * @param {string} a
 * @param {string} b
 */
const duplicateVersion = (version, a, b) =>
  new MigrationError(`duplicate migration version ${version}: ${a} and ${b}`, 2);

/** @param {string} filename */
export function parseMigrationFilename(filename) {
  const m = FILENAME_RE.exec(filename);
  return m ? { version: m[1], name: m[2] } : null;
}

/** @param {string | Buffer} content sha256 hex, CRLF normalised to LF */
export function checksum(content) {
  const text = content.toString("utf8").replace(/\r\n/g, "\n");
  return createHash("sha256").update(text).digest("hex");
}

/**
 * @typedef {{ version: string, name: string, checksum: string }} MigrationRef
 * @param {MigrationRef[]} local
 * @param {MigrationRef[]} applied
 * @returns {{ pending: MigrationRef[], ahead: string[] }}
 */
export function planMigrations(local, applied) {
  const sortedLocal = [...local].sort((a, b) => a.version.localeCompare(b.version));
  const newestLocal = sortedLocal.length ? sortedLocal[sortedLocal.length - 1].version : "";
  const localByVersion = new Map(sortedLocal.map((m) => [m.version, m]));
  if (localByVersion.size !== sortedLocal.length) {
    const first = new Map();
    for (const m of sortedLocal) {
      const prev = first.get(m.version);
      if (prev)
        throw duplicateVersion(m.version, `${m.version}_${prev}.sql`, `${m.version}_${m.name}.sql`);
      first.set(m.version, m.name);
    }
  }
  const appliedVersions = new Set(applied.map((a) => a.version));

  const ahead = [];
  let newestAppliedKnown = "";
  for (const a of [...applied].sort((x, y) => x.version.localeCompare(y.version))) {
    const l = localByVersion.get(a.version);
    if (!l) {
      if (a.version > newestLocal) ahead.push(a.version);
      else throw new MigrationError(`applied migration ${a.version} is missing locally`);
      continue;
    }
    if (l.checksum !== a.checksum) {
      throw new MigrationError(`checksum mismatch for applied migration ${a.version}`);
    }
    newestAppliedKnown = a.version;
  }

  const pending = sortedLocal.filter((m) => !appliedVersions.has(m.version));
  for (const m of pending) {
    if (m.version < newestAppliedKnown) {
      throw new MigrationError(`migration ${m.version} is older than the newest applied one`);
    }
  }
  return { pending, ahead };
}

/** @param {string} dir */
export async function readMigrationFiles(dir) {
  let entries;
  try {
    entries = await readdir(dir);
  } catch {
    throw new MigrationError("migrations directory not found", 2);
  }
  const files = [];
  /** @type {Map<string, string>} version -> first file name */
  const seen = new Map();
  for (const f of entries.filter((e) => e.endsWith(".sql")).sort()) {
    const parsed = parseMigrationFilename(f);
    if (!parsed) throw new MigrationError(`invalid migration file name: ${f}`, 2);
    const prev = seen.get(parsed.version);
    if (prev) throw duplicateVersion(parsed.version, prev, f);
    seen.set(parsed.version, f);
    const sql = await readFile(path.join(dir, f), "utf8");
    files.push({ ...parsed, sql, checksum: checksum(sql) });
  }
  return files;
}

/**
 * TUDO_OWNER_SUB: empty or unset -> undefined; otherwise a canonical (lowercased) non-nil UUID.
 * The message never contains the input.
 * @param {string | undefined} raw
 * @returns {string | undefined}
 */
export function parseOwnerSub(raw) {
  if (!(raw ?? "").trim()) return undefined;
  const v = toUserId(raw);
  if (!v) throw new MigrationError("TUDO_OWNER_SUB is not a valid UUID", 2);
  return v;
}

/** @param {unknown} err */
const errCode = (err) =>
  err && typeof err === "object" && "code" in err && typeof err.code === "string"
    ? err.code
    : undefined;

/** The guard applies from the migration that enables RLS (never from a table flag a later file could flip). */
const RLS_VERSION = "20261114200000";
const CREDIT_LEDGER_VERSION = "20261122120000";
const SPEND_METER_VERSION = "20261122140000";
const APP_KEYS_VERSION = "20261122160000";
const SUGGEST_CACHE_VERSION = "20261201120000";
const TRYON_RENDERS_VERSION = "20261212120000";
const CHARACTER_REFS_VERSION = "20261212140000";
const ADMIN_AUDIT_VERSION = "20261213140000";
const AI_CONFIG_VERSION = "20261213160000";
/** Table -> the first migration version from which the guard applies to it. */
const RLS_TABLES = Object.freeze({
  locations: RLS_VERSION,
  items: RLS_VERSION,
  item_photos: RLS_VERSION,
  wear_logs: RLS_VERSION,
  ai_settings: RLS_VERSION,
  credit_settings: CREDIT_LEDGER_VERSION,
  credit_grants: CREDIT_LEDGER_VERSION,
  credit_ops: CREDIT_LEDGER_VERSION,
  ai_spend_ops: SPEND_METER_VERSION,
  ai_app_keys: APP_KEYS_VERSION,
  suggest_cache: SUGGEST_CACHE_VERSION,
  tryon_renders: TRYON_RENDERS_VERSION,
  character_refs: CHARACTER_REFS_VERSION,
  admin_audit: ADMIN_AUDIT_VERSION,
  ai_config: AI_CONFIG_VERSION,
});

/**
 * Once items has RLS (T-019.4), a file must leave every TuDo table forced and the view security_invoker.
 * Messages carry table names only.
 * @param {import("pg").Client} client @param {string} version the file being applied
 */
async function assertRlsForced(client, version) {
  if (version < RLS_VERSION) return;
  const guarded = Object.entries(RLS_TABLES)
    .filter(([, from]) => version >= from)
    .map(([t]) => t);
  const { rows } = await client.query(
    `select c.relname, c.relrowsecurity as rls, c.relforcerowsecurity as forced, c.reloptions
       from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = any($1)`,
    [[...guarded, "items_with_stats"]],
  );
  const by = new Map(rows.map((r) => [r.relname, r]));
  for (const t of guarded) {
    const r = by.get(t);
    if (!r?.rls || !r.forced) throw new Error(`row level security not forced on ${t}`);
  }
  const view = by.get("items_with_stats");
  if (view && !(view.reloptions ?? []).includes("security_invoker=true")) {
    throw new Error("items_with_stats is not security_invoker");
  }
}

/** @param {number} ms */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {{ connectionString: string, dir: string, log?: (line: string) => void, lockWaitMs?: number, ownerSub?: string }} opts
 */
export async function runMigrations({
  connectionString,
  dir,
  log = () => {},
  lockWaitMs = 30000,
  ownerSub,
}) {
  const owner = parseOwnerSub(ownerSub);
  const files = await readMigrationFiles(dir);

  /** @type {import("pg").Client} */
  let client;
  try {
    client = new pg.Client({
      connectionString,
      connectionTimeoutMillis: 5000,
      application_name: "tudocuatui-migrate",
    });
    // Without a listener a dropped connection would throw an unhandled error event.
    client.on("error", () => {});
    await client.connect();
  } catch (err) {
    throw new MigrationError(
      "cannot connect to the database (DATABASE_URL not printed)",
      1,
      errCode(err),
    );
  }

  let locked = false;
  try {
    const deadline = Date.now() + lockWaitMs;
    for (;;) {
      const r = await client.query(`select pg_try_advisory_lock(${LOCK_KEY}) as ok`);
      if (r.rows[0].ok) {
        locked = true;
        break;
      }
      if (Date.now() >= deadline) throw new MigrationError("another migration is running");
      await sleep(Math.min(500, Math.max(10, lockWaitMs / 4)));
    }

    await client.query(
      `create table if not exists schema_migrations (
         version text primary key,
         name text not null,
         checksum text not null,
         applied_at timestamptz not null default now()
       )`,
    );
    const { rows } = await client.query("select version, name, checksum from schema_migrations");
    const { pending, ahead } = planMigrations(files, rows);

    if (ahead.length) {
      log(`warning: database is ahead of this image (${ahead.join(", ")}); nothing applied`);
      return;
    }
    if (!pending.length) {
      log("up to date");
      return;
    }

    for (const m of pending) {
      const file = files.find((f) => f.version === m.version);
      if (!file) continue;
      const started = Date.now();
      try {
        await client.query("begin");
        await client.query("set local lock_timeout = '10s'");
        await client.query("set local statement_timeout = '5min'");
        await client.query("set local tudo.migrating = 'on'");
        if (owner) await client.query("select set_config('tudo.owner_sub', $1, true)", [owner]);
        await client.query(file.sql);
        // A transaction-control statement in the file (end, abort, commit ... and chain) would have
        // dropped the transaction-local setting.
        const guard = await client.query(
          "select current_setting('tudo.migrating', true) = 'on' as ok",
        );
        if (!guard.rows[0].ok) throw new Error("migration ended the transaction itself");
        await assertRlsForced(client, file.version);
        await client.query(
          "insert into schema_migrations (version, name, checksum) values ($1, $2, $3)",
          [file.version, file.name, file.checksum],
        );
        await client.query("commit");
      } catch (err) {
        await client.query("rollback").catch(() => {});
        // Only the message is printed, never the PG `detail` (it can carry row values).
        const msg = err instanceof Error ? err.message : "unknown error";
        throw new MigrationError(`migration ${file.version} failed: ${msg}`, 1, errCode(err));
      }
      log(`applied ${file.version}_${file.name} (${Date.now() - started} ms)`);
    }
  } finally {
    if (locked) await client.query(`select pg_advisory_unlock(${LOCK_KEY})`).catch(() => {});
    await client.end().catch(() => {});
  }
}
