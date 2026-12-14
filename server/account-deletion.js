// @ts-check
// Account deletion runner CLI (F-1204.1): node server/account-deletion.js [--apply] [--limit 1..20].
// Dry run by default: prints "due N purging M" and claims nothing. --apply runs the same engine as the server timer
// (claim, Drive pass, purge) for up to `limit` due jobs. It cannot see the server's in-memory upload slots, so
// busy is 0 here; the DB render lease still defers a purge. Exit codes: 0 ok, 1 a job failed, 2 bad usage or config.
// Prints counts only: never a user id, email or Drive id.
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { createAccountDeletion } from "./accountDeletion.js";
import { createPool } from "./db.js";
import { createDriveClient, DriveConfigError, loadDriveConfig } from "./drive.js";
import { toUserId } from "./user.js";

const USAGE = "usage: account-deletion.js [--apply] [--limit 1..20]";

/**
 * CLI logic: returns the exit code.
 * @param {{ argv?: string[], env?: Record<string, string | undefined>, log?: (line: string) => void,
 *   error?: (line: string) => void, makeClient?: typeof createDriveClient,
 *   makePool?: (url: string) => ReturnType<typeof createPool>, makeEngine?: typeof createAccountDeletion,
 *   now?: () => number }} [o]
 */
export async function main({
  argv = process.argv.slice(2),
  env = process.env,
  log = console.log,
  error = console.error,
  makeClient = createDriveClient,
  makePool = createPool,
  makeEngine = createAccountDeletion,
  now = Date.now,
} = {}) {
  /** @type {ReturnType<typeof parseArgs>["values"]} */
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: { apply: { type: "boolean" }, limit: { type: "string" } },
    }));
  } catch {
    error(USAGE);
    return 2;
  }
  const raw = /** @type {string | undefined} */ (values.limit);
  const limit = raw === undefined ? 5 : /^\d{1,2}$/.test(raw) ? Number(raw) : 0;
  if (limit < 1 || limit > 20) {
    error(USAGE);
    return 2;
  }
  /** @type {ReturnType<typeof loadDriveConfig>} */
  let config;
  try {
    config = loadDriveConfig(env);
  } catch (err) {
    error(err instanceof DriveConfigError ? `config error: ${err.message}` : "deletion failed");
    return err instanceof DriveConfigError ? 2 : 1;
  }
  if (config.mode === "off") {
    error("drive not configured");
    return 2;
  }
  if (!env.DATABASE_URL) {
    error("DATABASE_URL is not set");
    return 2;
  }
  const ownerRaw = env.TUDO_OWNER_SUB;
  const ownerSub = ownerRaw ? toUserId(ownerRaw) : null;
  if (ownerRaw && !ownerSub) {
    error("config error: TUDO_OWNER_SUB");
    return 2;
  }
  /** @type {ReturnType<typeof createPool> | undefined} */
  let pool;
  try {
    pool = makePool(env.DATABASE_URL);
    const engine = makeEngine({
      pool,
      drive: makeClient({ config }),
      accountStore: null,
      ownerSub,
      busy: () => 0,
      now,
      log: () => {},
    });
    if (values.apply !== true) {
      const c = await engine.dueCounts();
      log(`due ${c.due} purging ${c.purging}`);
      return 0;
    }
    const r = await engine.runDue({ limit });
    log(`done ${r.done} deferred ${r.deferred} failed ${r.failed}`);
    return r.failed > 0 ? 1 : 0;
  } catch {
    error("deletion failed");
    return 1;
  } finally {
    await pool?.end().catch(() => {});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main());
}
