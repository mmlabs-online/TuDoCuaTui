# Security review — F-1202

## Attempt 1

## Security review: F-1202.1, attempt 1

**Verdict: PASS. No blockers.**

### Findings

🟢 **Migration** (`/home/user/TuDoCuaTui-b-F-1202/db/migrations/20261213140000_admin_audit.sql`)
- Lines 18-19: RLS is enabled and forced.
- Line 21: the insert policy is limited to the three writer values.
- Line 23: the select policy accepts only `admin-audit`.
- There is no UPDATE or DELETE policy, so the app role changes 0 rows.
- Lines 24-31: the guard triggers cover row-level update/delete and statement-level TRUNCATE. The function uses `search_path = ''` and is not SECURITY DEFINER.
- Lines 15-16: jsonb values must be objects and are capped at 2048 bytes. Line 13: `action` is checked against a regex.

🟢 **Writer list** (`/home/user/TuDoCuaTui-b-F-1202/server/db.js:45`): `ADMIN_AUDIT_WRITERS` exactly matches the policy. `withAdminAudit` (lines 206-214) is read-only and clears `app.user_id`.

🟢 **`recordAudit`** (`/home/user/TuDoCuaTui-b-F-1202/server/ai/adminAudit.js:37-82`)
- All checks run before any query: actor and target must be valid UUIDs, the action must be in the allowlist, and values must be flat plain objects with no nested data.
- Field names matching `key|hint|cipher|secret|token|prompt` are refused, and each value is capped at 2048 bytes.
- The insert is parameterised.

🟢 **Callers store no secrets.**
- `appKeys.js:90-94, 113-117` store only `{provider}`. No key, last-4, hint or ciphertext is written.
- `creditAdmin.js` stores only amounts.
- `characterStore.js:129-134` stores only the character id and versions. The Drive id, prompt and model are not stored.

🟢 **Same transaction:** every write uses the action's own transaction client, and the audit insert comes after the action's writes. If it fails, the whole action rolls back.

🟢 **`GET /api/admin/audit`** (`/home/user/TuDoCuaTui-b-F-1202/server/api.js:202-211` and `/home/user/TuDoCuaTui-b-F-1202/server/ai/adminAuditRoutes.js:28`)
- The route is behind the early `/api/admin/*` gate and also checks `canAdmin` itself.
- `parseAuditQuery` (`/home/user/TuDoCuaTui-b-F-1202/server/ai/adminValidate.js:58-75`) rejects unknown or repeated parameters.
- `before` must be 1-18 digits, which always fits in a bigint. `limit` must be 1-50.
- The query is parameterised keyset paging. Logs carry only a code.

🟡 **Append-only holds against app bugs, not against a compromised app.** No migration has any GRANT or REVOKE, which suggests the app connects as the role that owns the tables. That role could run `alter table admin_audit disable trigger` or `alter policy`, and line 5 of the migration documents that bypass. A role that cannot do this needs a split between the migration role and the runtime role, which is outside this ticket. **Follow-up:** separate owner and runtime roles, then `revoke update, delete, truncate on admin_audit` from the runtime role.

💭 **Note:** any code in the process can set `tudo.maintenance` and pass these policies. That matches the existing wrapper design, and since every query is parameterised I found no injection path to it.

### Follow-ups (out of scope)
- Split the DB owner and runtime roles, and revoke write privileges on `admin_audit` from the runtime role.
- Actor role is not stored (A10, already listed in the impl-log).
