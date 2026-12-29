# Ming's to-do (things only Ming can do)

Agents read this before `/run`. A ticket waits on an item only if it lists the item in `Needs Ming`.
Tick (`- [x]`) and date items when done. `/run` adds plan-approval and escalation items here.

## Always
- Review and merge the PRs that `/run` opens (`/status` lists them). Agents never merge.

## Setup
- [x] (2026-12-08) **M-1 — Set up TuDo on the stoktok Supabase project** (dashboard only, D17; never the CLI against it). — **Superseded (2026-12-08, Ming): Supabase was removed (T-016, D44).**
      **Deferred (D18, 2026-11-09):** run it when you are ready to use Supabase mode; until then TuDo's Supabase mode
      has no tables. Auth stays exactly as stoktok has it: no TuDo-specific sign-up or user changes.
      1. SQL Editor, read-only pre-checks: `select to_regclass('public.tudo_items'), to_regnamespace('tudo_private');`
         must return two nulls. `select defaclrole::regrole, defaclobjtype, defaclacl from pg_default_acl;` and note
         the result. Check that no Storage bucket `wardrobe` exists yet (note it if one does).
      2. Paste `supabase/migrations/20261106000000_init.sql` and run it, then
         `20261107120000_rls_hardening.sql` and run it, in that order. If either fails, stop and report the error;
         do not re-run part of a file.
      3. Auth → URL Configuration: no change needed for TuDo (password login, D19). Do not change the Site URL.
      4. Auth: no changes (D18). Log in to TuDo with your existing stoktok account.
      5. Put the stoktok Project URL and anon key in `.env.local` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).
- [x] (2026-12-08) **M-2 — Smoke test** (after F-001 is merged and M-1 is done): run `docs/qa/smoke-test.md` once in Supabase — **Superseded (2026-12-08, Ming): Supabase was removed (T-016, D44).**
      mode; fill in its results table; file each failure with `/ticket`.
- [ ] **M-3 — Branch protection** (after F-003 is merged): GitHub → Settings → Branches → `main`: require the `ci` check.
- [ ] **M-4 — Home-server deploy** (after T-007 is merged, D20): follow README → "Deploy".
      1. Docker Hub: create repo `mingming21400/tudocuatui` (public by default); the token in `DOCKERHUB_TOKEN` needs
         Read & Write on it.
      2. Repo secrets `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`, `DEPLOY_REPO_TOKEN`: done 2026-11-09.
      3. Setup PR on `mmlabs-online/deployment` (not a `release/*` branch): copy the two files from
         `deploy/deployment-repo/` and add the CODEOWNERS line (see its README). Merge it.
      4. Cloudflare: the published application `tudocuatui.mmlabs.online` points to `http://tudocuatui:3000`.
      5. `git push origin main:release/0.1.0`, then review and merge the PR it opens on the deployment repo.
      6. Open `https://tudocuatui.mmlabs.online` on a phone: local mode (demo items, no login); a deep URL also loads.
      7. After M-1: add repo secrets `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (anon/publishable key only),
         release `v0.1.1`, merge its deployment PR, log in on the phone with your stoktok email + password (D19).
      8. If a Cloudflare Pages project `tudocuatui` exists from the old M-4, delete it.
      Under D23 this flow continues in M-12 (database) and M-14 (first Node release). Steps 5-7 are superseded by
      M-14 (D23/D26).
- [x] (2026-12-08) **M-5 — Verify the migrations** (after M-1), read-only in SQL Editor: — **Superseded (2026-12-08, Ming): Supabase was removed (T-016, D44).**
      `select table_name, grantee, privilege_type from information_schema.role_table_grants where table_name like 'tudo\_%' and grantee in ('anon','authenticated') order by 1,2,3;`
      Expect SELECT, INSERT, UPDATE, DELETE for `authenticated` on the 4 tables, SELECT on the view
      `tudo_items_with_stats`, and no `anon` rows.
      `select relname, relrowsecurity from pg_class where relname like 'tudo\_%' and relkind = 'r';` Expect true on all 4.
      Settings → API → Exposed schemas must not list `tudo_private`.
      `select has_table_privilege('anon','public.tudo_items','select'), has_table_privilege('anon','public.tudo_items_with_stats','select'), has_schema_privilege('anon','tudo_private','usage'), has_function_privilege('anon','tudo_private.tudo_owns_location(uuid)','execute'), has_function_privilege('anon','public.tudo_set_updated_at()','execute'), has_function_privilege('authenticated','public.tudo_set_updated_at()','execute');` Expect all `false`.
- [ ] **M-6 — Phone checks** after each of these merges, on an iPhone and an Android phone: F-202.1 (photo
      upload), F-1002 (camera / library buttons), F-603 (30 photos), F-101 (login screen, dark mode).
      Write problems as `/ticket`.

- [x] (2026-12-08) **M-8 — Regenerate DB types once with the pinned script** (after F-002 is merged; needs Docker Desktop, Git Bash on Windows). — **Superseded (2026-12-08, Ming): Supabase was removed (T-016, D44).**
      (F-002's plan calls this "M-7"; renumbered because T-005.1 already uses M-7.)
      From the repo root on an up-to-date `main`:
      `npx supabase start` → `npx supabase db reset` → `pnpm db:types` → `npx supabase stop` (plain stop, no flags).
      Then `pnpm typecheck && pnpm format:check && pnpm test && pnpm build`.
      Expected diff in `src/types/database.ts`: the `graphql_public` blocks disappear from `Database` and `Constants`
      (the script now passes `--schema public`), plus possibly small changes in the helper types from the pinned CLI version.
      Anything else (a `tudo_*` table/column/enum change) means the committed types had drifted: tell Annie.
      If there is a diff and the checks pass, commit it as `solo: regenerate DB types with pinned CLI` (or ask Annie to /solo it).
      Do not run it while `scripts/test-db-shared.sh` is mid-run.
- [x] (2026-12-08) **M-9 — Rotate the cloudflared tunnel token** that is committed in plaintext in `mmlabs-online/deployment` — **Done (Ming, confirmed 2026-12-08).**
      `proxy/compose.yml` (found in T-007): create a new token, move it out of the repo, revoke the old one.
- [x] (2026-12-08) **M-10 — Deploy the AI settings function (T-009)** (superseded by M-14: D23/D26, no Supabase function deploy), after M-1 and after T-009 is merged. Needs `tudo_set_updated_at` — **Superseded (2026-12-08, Ming): Supabase was removed (T-016, D44).**
      from the init migration. Dashboard only for SQL and secrets (D17); the one CLI step is D22.
      1. Pre-checks (read-only): SQL Editor `select to_regclass('public.tudo_ai_settings'), to_regclass('public.tudo_ai_calls');`
         gives two nulls; Edge Functions has no `tudo-ai-settings`; Secrets has no `TUDO_AI_KEK` / `TUDO_ALLOWED_ORIGINS`.
         Also check Dashboard → Edge Functions → Secrets has no `ANTHROPIC_*` secret (e.g. `ANTHROPIC_CUSTOM_HEADERS`): the SDK still reads that one (T-009 security review).
      2. Migration: paste `supabase/migrations/20261110000000_tudo_ai_settings.sql` into the SQL Editor and run it once.
         If it fails, stop and report; do not re-run part of it.
      3. Verify (read-only): `select table_name, grantee, privilege_type from information_schema.role_table_grants where table_name in ('tudo_ai_settings','tudo_ai_calls') order by 1,2,3;`
         only `service_role` (and owner) rows, no `anon` / `authenticated`.
         `select relname, relrowsecurity from pg_class where relname in ('tudo_ai_settings','tudo_ai_calls');` both true.
         `select count(*) from pg_policies where tablename in ('tudo_ai_settings','tudo_ai_calls');` gives 0.
      4. Secrets (Dashboard → Edge Functions → Secrets; never `secrets set --env-file`):
         `TUDO_AI_KEK` = output of `openssl rand -base64 32`; keep a copy in the password manager BEFORE saving it
         (if lost, every user must re-enter their key). `TUDO_ALLOWED_ORIGINS` = `https://tudocuatui.mmlabs.online,http://localhost:8443`.
      5. Deploy (D22): `npx --yes supabase@3.0.0 login`, then
         `npx --yes supabase@3.0.0 functions deploy tudo-ai-settings --project-ref <stoktok ref>`.
         Add `--use-api` if `functions deploy --help` lists it (no Docker); otherwise Docker Desktop must be running.
         Always name the function. Never run `link`, `db ...`, or a deploy without a name.
         Then Dashboard → Edge Functions → `tudo-ai-settings` → "Verify JWT" shows off.
      6. Optional smoke test before T-010: log in to TuDo, DevTools → Application → Local Storage → `sb-<ref>-auth-token` →
         copy `access_token` (valid 1 h). Never put a token or key on a command line (it lands in shell history and `ps`):
         `read -rs T` (paste the token), `read -rs K` (paste the Claude key, only for `save`), then send the JSON body on stdin and the
         token via a header file on stdin too, e.g.
         `printf '%s' "$K" | jq -Rs '{action:"save",provider:"claude",model:"<model id>",apiKey:.}' | curl -s -X POST https://<ref>.supabase.co/functions/v1/tudo-ai-settings -H @<(printf 'Authorization: Bearer %s' "$T") -H "apikey: <anon key>" -H "Content-Type: application/json" --data-binary @-`
         Same for `get`
         (`jq -n '{action:"get"}' | curl ...`; shows `••••` + last 4), `test`, `deleteKey`. Finish with `unset K T`.
         Without the `Authorization` header expect 401. Gemini is not selectable yet (empty model list).
      7. Local DB tests (needs Docker): `npx supabase db reset && npx supabase test db`, then `bash scripts/test-db-shared.sh`;
         all files must pass, including `supabase/tests/rls_ai_settings.sql`.
      8. Optional: regenerate types with M-8 (`src/types/database.ts` has the two new tables added by hand).
      Rollback: the commented block at the top of the migration, plus Dashboard → delete function `tudo-ai-settings`.

- [x] (2026-11-11, confirmed by Ming) **M-11 — Cloudflare Access for TuDo** (D23, before data goes on the new backend): Cloudflare Zero Trust →
      Access → Applications → Add a self-hosted application for `tudocuatui.mmlabs.online` (same as stoktok), policy
      "Allow" for your email only (one-time PIN). Check that an incognito window gets the Access login page, and that
      `/version.txt` is also behind it. Without this, anyone with the URL can read and change the wardrobe.
- [x] (2026-11-11, mmlabs-online/deployment#38 merged; deploy-postgres run 42960617315 green) **M-12 — Register the TuDo database** (T-011, D23/D24; after T-011 is merged). In a clone of
      `mmlabs-online/deployment` on an up-to-date `main`:
      1. `git switch -c postgres/add-tudocuatui`. The name must NOT start with `release/`, or `pr-scope` fails.
      2. `bash postgres/scripts/add-app-db.sh tudocuatui`. Expect `generated …/tudocuatui.password` and
         `added tudocuatui …`. Never `cat`, paste or print the password file.
      3. Copy `deploy/deployment-repo/.github/workflows/deploy-tudocuatui.yml` from TuDo `main` over the deployment
         repo's copy. Do NOT copy `apps/tudocuatui/compose.yml` yet: it goes in with the first Node release (T-015).
      4. `git status` must show exactly `postgres/config/databases`, `postgres/secrets/apps/tudocuatui.password` and
         `.github/workflows/deploy-tudocuatui.yml`. Then
         `git add postgres/config/databases postgres/secrets/apps/tudocuatui.password .github/workflows/deploy-tudocuatui.yml`,
         `git commit -m "postgres: add tudocuatui database; deploy-tudocuatui writes DATABASE_URL"`, push, open the PR.
         The repo is private; committing the password file there is intended (deployment README, "Secrets").
      5. Merge. Only `deploy-postgres` runs (nothing under `apps/tudocuatui/` changed). Wait for green and the log
         line `role and database 'tudocuatui' ready`. If it fails in the `app databases` step, read which app failed.
      6. Verify on the Mac (read-only, no password):
         - `docker compose -p postgres -f ~/srv/postgres/compose.yml exec postgres psql -U postgres -tAc "select datname from pg_database where datname='tudocuatui'"` returns `tudocuatui`.
         - same command with `-tAc "select rolname, rolsuper, rolcreaterole, rolbypassrls from pg_roles where rolname='tudocuatui'"` returns `tudocuatui|f|f|f`.
         - `grep -x tudocuatui ~/srv/postgres/config/databases` matches.
      7. Later (T-015): the first Node release PR also gets `apps/tudocuatui/compose.yml` from the draft (T-015 adds
         its own M-item).
      8. Password rotation: change the file in the deployment repo (a `postgres/**` merge), then run
         `deploy-tudocuatui` with `workflow_dispatch` from `main` so the env file is rewritten.
- [x] (2026-11-11) **M-13 — Cloudflare Access values for the Node server** (D23, after M-11, before T-015): in Zero Trust →
      Access → Applications → TuDo → Overview, copy the **Application Audience (AUD) Tag**, and from Settings →
      Custom Pages the **team domain** (`<team>.cloudflareaccess.com`). Paste both into T-015's *Notes / answers
      from Ming*. Neither is secret. The Node server refuses to start in production without them.
- [x] (2026-11-10) **PR #28 (T-009)** — merged by Ming. Its Supabase parts (Edge Function, migration) are not deployed under D23; T-016 removes or ports them.

- [x] (2026-11-11, v0.2.0 live via mmlabs-online/deployment#40; deploy run 42981344358 green: backup → migrate → deploy) **M-14 — First Node release** (D26, after T-015 is merged and M-11, M-12, M-13 are done; with A1 option A the
      Supabase repo secrets stay as they are):
      1. From an up-to-date `main`: `git push origin main:release/X.Y.Z` (next minor, for example `v0.2.0`). Wait for
         `release` to go green. It opens `release/tudocuatui-vX.Y.Z` on the deployment repo. Do not merge it yet.
      2. In a clone of `mmlabs-online/deployment`: `git fetch origin && git switch release/tudocuatui-vX.Y.Z`. Copy
         `deploy/deployment-repo/apps/tudocuatui/compose.yml` from TuDo `main` over `apps/tudocuatui/compose.yml`,
         verbatim.
      3. `git diff --name-only origin/main...HEAD` plus the working tree must show exactly
         `apps/tudocuatui/compose.yml` and `apps/tudocuatui/release.env`. Then
         `git commit -am "tudocuatui: Node server compose (T-015)"` and `git push`. `pr-scope` must be green.
      4. Merge the PR as one push to `main` (squash or merge commit). Never merge the two files separately: the
         rollback pairs them.
      5. Watch `deploy-tudocuatui`: `pull` reports `migrate=true`, then `backup`, `migrate` and `deploy` succeed, and
         the PR comment says `deployed`.
      6. Check: an incognito window gets the Access login page; signed in, `/version.txt` is `vX.Y.Z`;
         `/api/locations` returns 200 JSON (`{"locations":[...]}`). A 401 means JWKS egress or the AUD/team domain is
         wrong: check `docker compose -p tudocuatui logs --tail 50 tudocuatui` on the Mac (never print the env file).
         The app on the phone looks as today (Supabase mode, A1 option A) until T-014.
      7. If the comment says `restored`: nginx is running again with its own compose, migrations are kept (harmless).
         Read `docker logs`, tell Annie, and do not retry by hand. A deliberate rollback later is a non-`release/` PR
         on the deployment repo that reverts both files in `apps/tudocuatui/`.

- [x] (2026-11-16, Ming: photos read and upload work in production) **M-15 — Connect Google Drive for TuDo photos** (D27; after T-005.1 and T-005.5 are merged). Never paste a
      client secret or token into chat, a ticket, the TuDo repo or a command line.
      2026-11-15: photos worked in production, then `photo_read_failed {code: drive_auth}` (503 photos_unavailable): the refresh token is dead. Do the Recovery below (consent screen **In production**, re-run drive-connect, overwrite the 4 secrets, redeploy, smoke).
      1. Google Cloud console, Ricotdin's project: APIs & Services → enable **Google Drive API** (if not on).
         OAuth consent screen → Publishing status **In production** (in "Testing" the token dies after 7 days).
         Credentials → Create credentials → OAuth client ID → type **Desktop app**, name `TuDoCuaTui` →
         Download JSON (`client_secret_….json`).
      2. No GitHub environment (D28): the four values are **repository secrets** of `mmlabs-online/deployment`
         (Settings → Secrets and variables → Actions), set in step 5. No secrets yet at this point.
         The secrets were first added to the TuDoCuaTui repo by mistake: delete them there (Settings → Secrets →
         Actions), nothing in TuDoCuaTui reads them.
      3. Merge the setup PR the orchestrator opened (`setup/tudocuatui-drive-secrets`, two files). Its merge runs
         `deploy-tudocuatui` once: expect `deployed`, and the app not
         restarted (no secrets yet, photos stay off).
      4. On your computer (Node 22, Mac or Windows), in an up-to-date TuDo checkout:
         `node scripts/drive-connect.mjs --client-file <path to client_secret_….json>`.
         Open the printed URL, sign in with **Ricotdin's** Google account, allow. Check the printed account email.
         The script finds or creates the `TuDoCuaTui` folder (do not create it by hand), prints its id, and writes
         the file `drive-secrets.env` in the folder `.config/tudocuatui` of your home folder (mode 600; outside any git folder);
         the script prints the full path, use that exact path in steps 5 and 6.
      5. `gh auth status` (an account with admin on `mmlabs-online/deployment`), then run the command the script
         printed (it has the full path; do not type `~`, PowerShell and cmd do not expand it), for example
         `gh secret set -f /Users/<you>/.config/tudocuatui/drive-secrets.env -R mmlabs-online/deployment`
         or `gh secret set -f C:\Users\<you>\.config\tudocuatui\drive-secrets.env -R mmlabs-online/deployment`.
         Check `gh secret list -R mmlabs-online/deployment` shows exactly
         `TUDOCUATUI_DRIVE_FOLDER_ID`, `TUDOCUATUI_GOOGLE_CLIENT_ID`, `TUDOCUATUI_GOOGLE_CLIENT_SECRET`,
         `TUDOCUATUI_GOOGLE_REFRESH_TOKEN`. If `gh` rejects `-f`, set each one with
         `gh secret set <NAME> -R mmlabs-online/deployment` and paste the value at the hidden prompt.
      6. Delete `drive-secrets.env` (the path from step 4) and the downloaded `client_secret_….json`
         (Windows: also empty the Recycle Bin).
      7. Deploy. Check `https://tudocuatui.mmlabs.online/version.txt`. If that release is older than the first release
         that contains T-005.1, cut one: `git push origin main:release/X.Y.Z`, then merge its deployment PR. Otherwise:
         Actions → `deploy-tudocuatui` → Run workflow from `main`. Expect `deployed`. On the Mac:
         `docker compose -p tudocuatui logs --tail 20 tudocuatui` shows `drive configured`. Never print the env file.
      8. Smoke, on the Mac in a clone of `mmlabs-online/deployment` on an up-to-date `main`:
         `docker compose -p tudocuatui -f apps/tudocuatui/compose.yml --env-file apps/tudocuatui/release.env exec tudocuatui node server/drive-smoke.js`.
         Expect every step `ok` and exit 0. Exit 2 = not configured (secrets missing, or the image predates T-005.1).
         `FAIL drive_auth` → Recovery. `FAIL drive_folder_not_found` → the folder id is wrong: re-run steps 4–7.
      9. In Ricotdin's Drive: the folder `TuDoCuaTui` exists and holds no `tudo-smoke-…` file.
      Recovery (photos fail with `drive_auth`: token revoked, 6 months unused, consent screen back in Testing, client
      secret reset or client deleted): if the client is gone or its secret was reset, do step 1's Credentials part again.
      If the cause was the consent screen back in "Testing", set it to **In production** again first (step 1), otherwise
      the new token dies in 7 days.
      Then steps 4, 5 (overwrites all four), 6, then Run workflow `deploy-tudocuatui` from `main` (the changed env file
      restarts the app), then step 8. The script finds the same folder, so the id does not change.
      Turn photos off (or undo a bad deploy): `gh secret delete <NAME> -R mmlabs-online/deployment`
      for all four names, then Run workflow from `main`: the env file goes back to `DATABASE_URL` only and the app
      restarts with `drive not configured`. A manual run has no automatic restore, so this is the way back.
      Deleting the GitHub secrets does not revoke the token. When turning photos off for good, also revoke it at
      Google: Google Account → Security → Third-party connections → TuDoCuaTui → Remove access.
      If a secret leaked (file committed, pasted, shared): (a) Google Account → Security → Third-party connections →
      remove TuDoCuaTui (revokes the refresh token); (b) Cloud console → Credentials → the `TuDoCuaTui` client →
      reset the client secret (or delete the client and create a new one, step 1); (c) redo steps 4, 5, 6 and Run
      workflow `deploy-tudocuatui` from `main`; (d) delete every copy of the leaked file.

### T-018.2 — AI key encryption (D30; plan `work/tickets/T-018.2/plan.md`)
- [ ] **M-16 — Deploy the AI KEK** (after T-018.2 is merged). Never paste the value into a chat, ticket or log.
      1. On the Mac: `mkdir -p ~/.config/tudocuatui && umask 077 && openssl rand -base64 32 | tr -d '\n' >
         ~/.config/tudocuatui/ai-kek.txt`. Do not `cat` the file.
      2. Bitwarden, **personal** collection, item "TuDoCuaTui AI_KEK": paste the value from the file. Copy it with
         `pbcopy < ~/.config/tudocuatui/ai-kek.txt` and clear the clipboard afterwards.
      3. `gh secret set TUDOCUATUI_AI_KEK -R mmlabs-online/deployment < ~/.config/tudocuatui/ai-kek.txt`. Check that
         `gh secret list -R mmlabs-online/deployment` shows the name.
      4. `rm ~/.config/tudocuatui/ai-kek.txt`.
      5. Merge the setup PR `setup/tudocuatui-ai-kek` on `mmlabs-online/deployment`, which contains the two drafted
         files (`deploy/deployment-repo/` here). If no PR was opened, copy the two files into one, on a branch whose
         name does not start with `release/`.
      6. Check that `/version.txt` shows a release that contains T-018.1. If it does not, cut a release, as in M-15
         step 7. Then go to Actions → `deploy-tudocuatui` → Run workflow from `main`. On the Mac,
         `docker compose -p tudocuatui logs --tail 20 tudocuatui` should show `ai configured`.
      7. Signed in through Access, `https://tudocuatui.mmlabs.online/api/ai-settings` should return
         `{"settings":null}`.
      8. Optional (real-key check; T-010 has no UI yet). In the browser console on the signed-in app:
         `await fetch("/api/ai-settings",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({provider:"claude",model:"claude-haiku-5-5",apiKey:prompt("key")})}).then(r=>r.status)`
         then `await fetch("/api/ai-settings/test",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}).then(r=>r.json())`.
         Expect `{ok:true}`; a wrong key gives `invalid_key`.
      A key saved now is cleared by T-019.3 (per-user keys, D33); enter it again after that release.
      KEK lost: generate a new one (steps 1-4), Run workflow, enter the key again. KEK leaked: first revoke the Claude key in the Anthropic console (KEK + any DB dump decrypts it), then generate a new KEK (steps 1-4), Run workflow, and enter a **new** key.
      Turn AI off: `gh secret delete TUDOCUATUI_AI_KEK -R mmlabs-online/deployment`, then Run workflow.

### T-019 — sign in with mmlabs Identity (D31; plan `work/tickets/T-019/plan.md`, where these are numbered M-16–M-21)
- [x] (2026-11-15) **M-17 — Your mmlabs `sub`** (before the first production release that contains T-019.1; no longer blocks writing or merging the code, D37). Create / use your account on `api.mmlabs.online`
      (sign-up exists, USR-01); read `user.id` from the login response (or ask the org-admin-api operator). Paste it
      under T-019 *Notes / answers from Ming*. Not secret. Double-check it: a wrong value hands the wardrobe to
      another account.
      Note 2026-11-14: sign-up needs a registered app origin **and** a Turnstile token, so the realistic path is TuDo's own
      sign-up page (T-019.7) or another registered app with a sign-up UI. See T-019.1 note: the `sub` is only needed when
      the T-019.1 migration runs in production (M-18), not to write the code.
      2026-11-15 (Ming): sign up **through another registered app** that has a sign-up page (or ask the org-admin-api operator), not through TuDo — TuDo's sign-up page ships in T-019.7, after the T-019.1 release that needs this `sub`.
      2026-11-15 (Ming: "chọn B"): no registered app runs sign-up in production yet, and every TuDo release from `main` needs `TUDO_OWNER_SUB` to start (T-019.1/T-019.2/T-019.13), so TuDo cannot host the bootstrap sign-up. **Path: ask org-admin-api for a CLI `create-account` (org-admin-api USR-09, PR https://github.com/mmlabs-online/org-admin-api/pull/29; draft kept at `work/tickets/T-019/upstream-USR-09-create-account.md`).** Then: M-19 (register `tudocuatui`) → `create-account --email <you> --join tudocuatui` on the Mac → copy `user_id` here → M-24 → M-18 → release → M-21.
- [ ] **M-18 — Backup before the ownership migration** (before merging the first release PR that contains T-019.1; do not cut that release until M-17 is done, D37): set `TUDO_OWNER_SUB: <your sub>` on the `migrate` service in the release PR's `apps/tudocuatui/compose.yml` (empty = unset; a populated DB then fails the migrate step and the old app keeps running);
      take a manual `pg_dump` of `tudocuatui` on the Mac (in addition to the deploy's `backup` step) and keep it;
      after deploy, run the read-only `user_id is null` count (expect 0).
      Owner check (T-019.1 security review): copy the `sub` from the Identity login/userinfo response for your own account (not from memory); after the deploy run, read-only, `select distinct user_id from <t>` on `locations`, `items`, `item_photos`, `wear_logs`, `ai_settings` — each must return exactly that value (and no null).
      2026-11-14 (T-019.2 plan A1, A8, A12): the first release will contain both T-019.1 (expand) and T-019.2 (contract). Set the owner **once** through the `x-owner-sub` anchor in `apps/tudocuatui/compose.yml` (it feeds both `migrate` and the app; an empty value makes the app exit 2). After the contract is applied the old image cannot write: rollback = restore this backup (or the manual down SQL in the migration header).
      2026-11-14 (T-019.3 plan A1, A12–A13): if the release also contains T-019.3, the saved AI key is cleared (v1 keys are not bound to a user). After the deploy: re-enter your Claude key in Settings and press Test; read-only check `select user_id, provider, key_hint is null from ai_settings` shows your `sub`.
      2026-11-14 (T-019.4 plan A9): after this release RLS is FORCEd, so run the read-only checks above as `postgres` (or `set app.user_id = '<your sub>'` first) — as the `tudocuatui` role they return 0 rows. Extra read-only check: `select relname, relrowsecurity, relforcerowsecurity from pg_class where relname in ('locations','items','item_photos','wear_logs','ai_settings')` → all `t`.
      2026-11-15: the v0.2.6 deploy (deployment run 43691883253) stopped at migrate (`rows exist but TUDO_OWNER_SUB is not set`); v0.2.5 kept running, `ai_settings` (T-018) was applied. Owner-sub PR: https://github.com/mmlabs-online/deployment/pull/69 — take the manual `pg_dump` first; merging it redeploys v0.2.6.
      2026-11-15: deployment#69 merged; deploy run 43704478198 `deployed`: applied 20261113120000_user_ownership_expand, 20261114120000_user_ownership_contract, 20261114180000_ai_settings_per_user, 20261114200000_row_level_security; v0.2.6 healthy (access mode). Remaining: the read-only owner/RLS checks and re-entering the Claude key, then tick.
- [x] (2026-11-15, Ming: Postgres 17) **M-24 — Check the production Postgres version** (before the first release containing T-019.2): read-only `select current_setting('server_version_num');` on the `tudocuatui` database must be ≥ 150000 (PG 15+; the contract migration uses `on delete set null (col)` and refuses older versions).
- [x] (2026-11-15, done by Ming; site key recorded on T-019.7) **M-25 — Turnstile site key for TuDo** (blocks T-019.7). In Cloudflare Turnstile, on the widget whose secret org-admin-api uses (`TURNSTILE_SECRET_KEY`): add hostname `tudocuatui.mmlabs.online`; in org-admin-api add `tudocuatui.mmlabs.online` to `TURNSTILE_ALLOWED_HOSTNAMES` and redeploy. Then paste the widget's **public site key** (not the secret) under T-019.7 *Notes / answers from Ming*.
- [x] (2026-11-15) **M-19 — Register app `tudocuatui`** in org-admin-api production (after its USR-07 CLI exists): origin
      `https://tudocuatui.mmlabs.online` only (no localhost), `join_policy = open`.
      Status 2026-11-14: USR-07 is merged and live (org-admin-api v0.1.3, deployment#63). **Can be done now:** Actions → `ops-org-admin-api` → command `register-app`, inputs
      `key=tudocuatui`, `name=TuDoCuaTui`, `origins=https://tudocuatui.mmlabs.online`, `join_policy=open`,
      `org_mode=none`; run with `dry_run` on first, approve the `org-admin-api-ops` environment, then again with
      `dry_run` off (org-admin-api `docs/deploy.md`, "Register an app"). After this, M-17 (your `sub`) becomes possible:
      sign up from TuDo's sign-up page once T-019.7 is live, or from another registered app.
- [x] (2026-11-15) **M-20 — Make your account usable:** verify your email (USR-04, live) and join `tudocuatui` with the USR-03b join
      endpoint (live in v0.1.3; `join_policy=open`). No staff role assignment needed any more (A9 superseded 2026-11-14).
- [x] (2026-11-16, identity mode live via deployment#71; Ming signs in and uploads) **M-21 — Switch production to Identity (Access stays on):** release containing T-019.5–T-019.8; set
      `TUDO_AUTH_MODE: identity` and `MM_IDENTITY_ISSUER: https://api.mmlabs.online` in the release PR's compose;
      verify sign-in/out on phone and desktop, photos, and isolation with a second test account temporarily added to
      the Access policy (A16). Rollback: `TUDO_AUTH_MODE: access`.
      2026-11-15 (D39): Access is already gone; identity switch PR https://github.com/mmlabs-online/deployment/pull/71 (v0.2.6). After deploy: `/healthz` shows `auth: identity`, sign in in a private window, re-enter the Claude key.
- [x] (2026-11-17, Ming confirmed in session) **M-22 — Finish the Access removal** (after the release that contains T-019.9, PR on branch `claude/magical-cori-2ssw8l`; M-21 done):
      1. Merge the T-019.9 release PR on `mmlabs-online/deployment` as usual. No compose change is needed: the new image accepts the current compose.
      2. `curl -s https://tudocuatui.mmlabs.online/healthz` → `{"status":"ok","auth":"identity"}`.
      3. `curl -i https://tudocuatui.mmlabs.online/api/items` → `401`.
      4. In a private window the site shows TuDo's sign-in (not a Cloudflare Access page). Sign in on the phone: items and photos load.
      5. Cloudflare Zero Trust → Access → Applications: no application for `tudocuatui.mmlabs.online` (already removed per D39; confirm only).
      6. Tick. The leftover `CF_ACCESS_*` lines in the deployment compose are M-26 and do not block this tick.
      Rollback: release an older image by the usual path. Keep `TUDO_AUTH_MODE: identity` in the compose while a rollback to any image released before T-019.9 (currently ≤ v0.2.8) may be needed; those images default to Access mode when the variable is unset and the site would be down.
- [ ] **M-26 — Deployment repo: drop the Access variables** (`mmlabs-online/deployment`, `apps/tudocuatui/compose.yml`; any time, before or after the T-019.9 release):
      - Remove `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` from the `tudocuatui` service.
      - Update the header comments: no Access JWT; egress to `api.mmlabs.online` for JWKS; no `TUDO_ACCESS_DISABLED`.
      - **Keep** `TUDO_AUTH_MODE: identity` and `MM_IDENTITY_ISSUER: https://api.mmlabs.online` (pre-T-019.9 images need them on a rollback).
      - Merging redeploys the same image; check `/healthz` → `auth: identity` afterwards. The repo mirror `deploy/deployment-repo/apps/tudocuatui/compose.yml` shows the target shape (its comment says "≤ v0.2.6"; read it as "any image before T-019.9, currently ≤ v0.2.8").

### F-701 — photo tagging

- [ ] **M-23 (optional) — Real-key smoke test:** after a release containing F-701 is deployed and a Claude key is saved
      in Settings (T-010), open the app, and in the browser console run
      `fetch("/api/ai/tag-photo", {method:"POST", headers:{"Content-Type":"image/jpeg"}, body: <a small JPEG File from an <input type=file>>}).then(r => r.json())`.
      Expect `{"suggestion":{...}}` with a Vietnamese `name`. This is the only check against the real Anthropic API
      (model ids and the tool-use response shape are taken on trust). T-019.3 clears the saved key later; enter it again then.

### F-1001 — Installable PWA
- [ ] **M-87 — After F-1001 is deployed:** check Cloudflare and both phones.
      Cloudflare, for `tudocuatui.mmlabs.online`: Browser Cache TTL is "Respect Existing Headers", and no Cache Rule or
      Page Rule caches everything or overrides the origin's cache headers. Then
      `curl -sI https://tudocuatui.mmlabs.online/sw.js` shows `content-type: text/javascript` and
      `cache-control: no-cache`, and `cf-cache-status` is not a `HIT` with a growing `age`; repeat for
      `/manifest.webmanifest` (`application/manifest+json`, `no-cache`).
      Android Chrome and iPhone Safari:
      1. Install to the home screen. Check the shirt icon and the name, and that the app opens without browser bars.
      2. Sign in inside the installed app. iOS may need a separate sign-in from Safari.
      3. Take a photo and pick one from the library.
      4. Export CSV and JSON on the iPhone. The installed app may handle downloads differently from Safari.
      5. Check the top and bottom edges on a notched phone, including AI settings and the admin page, light and dark.
      6. Open a verify or reset email link. It is expected to open in the browser, not in the installed app.
      7. At the **next** release, bring the installed app back from the background: "Có bản mới" appears, and "Tải lại"
         moves the "Phiên bản" line to the new version.

## Plan approvals and escalations
<!-- /run appends items here, e.g. "- [ ] Approve plan for F-101: work/tickets/F-101/plan.md" -->
- [x] (2026-11-15, approved in session) Approve plan for T-019.7 (branch `claude/magical-cori-2ssw8l`): work/tickets/T-019.7/plan.md — SPA sign-in/sign-up/verify wired to Identity; confirm A1–A16 (A3 gate only for `auth: identity`, A6 distinct `no_access` notice, A9 sign-up does not sign in, A11 positional args kept); one ticket (~1,600 lines incl. tests)
- [x] (2026-11-14, approved in session) Approve plan for T-019.3 (branch `claude/magical-cori-2ssw8l`): work/tickets/T-019.3/plan.md — per-user AI settings; confirm A1–A18 (A1 key cleared and re-entered, A4 global ceilings test 300/h save 600/h tag 2000/24h, A8 tag 1/user 2 total, A9 in-flight before limiter, A12 not image-rollback-safe); ~650 lines kept as one ticket
- [x] (2026-11-14, approved in session) Approve plan for T-019.2 (branch `claude/magical-cori-2ssw8l`): work/tickets/T-019.2/plan.md — owner scoping + contract migration; confirm A1–A19 (A1 ship T-019.1+T-019.2 together, A3 strict single-owner check, A4 foreign-id responses, A5 photo cap 2/user 3 total, A8 not image-rollback-safe); ~1,000 lines kept as one ticket
- [x] (2026-11-14, approved in session) Approve plan for F-701 (branch `claude/magical-cori-2ssw8l`): work/tickets/F-701/plan.md — AI photo tagging on the Node server (`POST /api/ai/tag-photo`), Claude only, Gemini split to F-701.1; confirm A1–A16 (A1 Claude only, A2 no zod/SDK, A3 100/day, A4 four new error codes, A5 disclosure in F-702) and C1–C9
- [x] (2026-11-13, approved in session) Approve plan for T-018.2 (branch `claude/magical-cori-2ssw8l`): work/tickets/T-018.2/plan.md — AI key test endpoint + AI_KEK deploy wiring, seams for per-user keys (D33); confirm A1–A12 (A1 refuse AI when auth off, A3 saving a real key now means one re-entry after T-019.3) and C1–C6
- [x] (2026-11-13, approved in session) Approve plan for T-019.11 (branch `claude/magical-cori-2ssw8l`): work/tickets/T-019.11/plan.md — auth screens UI only (sign-in, sign-up, verify email), dev-only preview `/auth-preview.html`; confirm A1–A15 and the draft Vietnamese copy
- [x] (2026-11-13, approved in session, A1–A20 defaults) Approve plan for T-019 (branch `claude/magical-cori-2ssw8l`): work/tickets/T-019/plan.md — sign in with mmlabs Identity; umbrella plan, split T-019.1–T-019.10; confirm A1–A20 (A1 two-step migration, A3 RLS now, A5 photos as blob URLs, A6 per-user AI keys, A7 quotas as follow-up, A9 interim membership via USR-02c)
- [x] (2026-11-12) Approve plan for T-018 (branch `ticket/T-018`): work/tickets/T-018/plan.md — AI settings on the Node server; split T-018.1/T-018.2; changes C1–C14, assumptions A1–A12
- [x] (2026-11-12) Approve plan for T-005.2 (branch `claude/loving-fermi-t90upb`): work/tickets/T-005.2/plan.md — photo upload/delete via Drive (slice 1; sweep → T-005.6); confirm A1–A19
- [x] (2026-11-11) Approve plan for T-005.5 (branch `claude/loving-fermi-t90upb`): work/tickets/T-005.5/plan.md — Drive connect script + deploy secrets + M-15 runbook; confirm A1–A14 (A2, A3, A7)
- [x] (2026-11-11) Approve plan for T-005.1 (branch `claude/loving-fermi-t90upb`): work/tickets/T-005.1/plan.md — Node server ↔ Google Drive; confirm A1–A17 (A2, A4, A5, A6 are the real choices)
- [x] (2026-11-13, approved in session) Approve plan for T-016 (branch `claude/loving-fermi-t90upb`): work/tickets/T-016/plan.md — remove Supabase; confirm A1–A6
- [x] (2026-11-11) Approve plan for T-015 (branch `claude/loving-fermi-t90upb`): work/tickets/T-015/plan.md — Node image + deploy switch; confirm A1–A15 (A1: keep or drop `VITE_SUPABASE_*` build args)
- [x] (2026-11-11) Approve plan for T-013.2 (branch `claude/loving-fermi-t90upb`): work/tickets/T-013.2/plan.md — `/api` endpoints; confirm new assumptions A15–A27 (A8–A14 already approved)
- [x] (2026-11-10) Approve plan for T-013 (branch `claude/loving-fermi-t90upb`): work/tickets/T-013/plan.md — slice T-013.1 (Node server shell, static SPA, health, Cloudflare Access guard); confirm A1–A14 (A8–A14 fix the T-013.2 `/api` contract)
- [x] (2026-11-10) Approve plan for T-012 (branch `claude/loving-fermi-t90upb`): work/tickets/T-012/plan.md — Postgres schema + `server/migrate.js` runner; confirm assumptions 1–10 (new `pg` dependency; is there real Supabase data to move?)
- [x] (2026-11-10) Approve plan for T-011 (branch `claude/loving-fermi-t90upb`): work/tickets/T-011/plan.md — `tudocuatui` DB on shared Postgres + migrate-guarded deploy drafts; confirm A1–A9 and decide P1 (R2/RLS for the D23 backend)
- [x] (2026-11-10) Approve plan for T-009 (branch `claude/loving-fermi-t90upb`): work/tickets/T-009/plan.md — AI settings storage + encrypted key + `tudo-ai-settings` function; confirm C1–C9 and A1–A12
- [x] (2026-11-10) Approve plan for T-008 (branch `claude/loving-fermi-t90upb`): work/tickets/T-008/plan.md — release version in the UI footer + version.txt; confirm assumptions 1–9
- [x] (2026-11-10) Approve plan for T-007 (branch `claude/loving-fermi-t90upb`): work/tickets/T-007/plan.md — self-host via Cloudflare Tunnel + stoktok-style release/deploy; confirm assumptions A1–A11
- [x] (2026-11-09) Approve plan for T-006 (branch `claude/loving-fermi-t90upb`): work/tickets/T-006/plan.md — email + password login, magic link removed; confirm assumptions A1–A5
- [x] (2026-11-07) Approve plan for T-003 (branch `ticket/T-003`): work/tickets/T-003/plan.md — new RLS migration; changes vs ticket listed as C1–C9
- [x] (2026-11-08) Approve plan **Revision 2** for T-003 (branch `ticket/T-003`): work/tickets/T-003/plan.md — attempt 1 hit policy recursion; fix uses a `private.owns_location()` helper; new changes C10–C13
- [x] (2026-11-08) Approve plan for T-004 (branch `ticket/T-004`): work/tickets/T-004/plan.md — shared stoktok DB, `tudo_` prefix, explicit grants; changes vs ticket C1–C13
- [x] (2026-11-08) Approve plan for F-007 (branch `ticket/F-007`): work/tickets/F-007/plan.md — drops `_redirects`, see "Changes vs ticket scope"
- [x] (2026-11-07) Approve plan for F-101 (branch `ticket/F-101`): work/tickets/F-101/plan.md
- [x] (2026-11-12) Approve plan for T-017 (branch `claude/loving-fermi-t90upb`): work/tickets/T-017/plan.md — new category list; confirm A1–A10 (A1 mapping bag→Phụ kiện, sport/home→Loại khác; A2 ids; A4 Supabase left as-is)
- [x] (2026-11-15) Approve plan for T-019.13 (branch `claude/magical-cori-2ssw8l`): work/tickets/T-019.13/plan.md — owner lane, 15 s + 5 s upload deadline, `TUDO_OWNER_SUB` required in identity mode; quotas split to new T-019.14 (proposed 500 photos / 50 uploads per day per user); privacy notice in T-019.10
- [x] (2026-11-15) Approve plan for T-019.14 (branch `claude/magical-cori-2ssw8l`): work/tickets/T-019.14/plan.md — confirm A1 (500 stored photos / 50 uploads per 24 h per user, owner exempt), 409 `photo_quota_exceeded`, and the two Vietnamese error strings
- [x] (2026-11-15) Approve plan for T-019.10 (branch `claude/magical-cori-2ssw8l`): work/tickets/T-019.10/plan.md — join screen copy (Approach step 4) and the photo privacy notice (join screen + photo picker in API mode)
- [x] (2026-11-15) Approve plan for T-019.12 (branch `claude/magical-cori-2ssw8l`): work/tickets/T-019.12/plan.md — forgot/reset copy and the shared token-page path list
- [x] (2026-11-16) Approve plan for T-021 (branch `claude/magical-cori-2ssw8l`): work/tickets/T-021/plan.md — choose C1 (folder-id cache: memory default / DB table) and C2 (script DB read: reuse photo-sweep task default / new task + policy)
- [x] (2026-11-16) Approve plan for T-019.9 (branch `claude/magical-cori-2ssw8l`): work/tickets/T-019.9/plan.md — confirm A1 (`TUDO_AUTH_MODE` optional, only `identity`, anything else exits 2), A2 (leftover `CF_ACCESS_*` / `TUDO_ACCESS_DISABLED` ignored), A5 (auth UI untouched, follow-up), A9 (a redirect on `/healthz` falls back to local mode — accepted risk); M-22 text and new M-26 are added on DONE
- [x] (2026-11-16) Approve plan for T-023 (branch `claude/magical-cori-2ssw8l`): work/tickets/T-023/plan.md — password minimum 12 → 6 in sign-up/reset; decision D43 (6 is weak; 6–7 char passwords get no `too_common` check). After release: verify on production that a 6–11 char password signs up / resets without `too_short` (org-admin-api ≥ v0.1.6, no `PASSWORD_MIN_LENGTH` override)
- [x] (2026-11-17) Approve plan for F-701.1 (branch `claude/magical-cori-2ssw8l`): work/tickets/F-701.1/plan.md — **confirm the Gemini model ids** (A1: default `gemini-2.5-flash`, plus `gemini-2.5-flash-lite`, `gemini-2.5-pro`; check ai.google.dev/gemini-api/docs/models), A2 (400 mapping), A3 (thinking budget), A4 (free-tier data-use notice → follow-up), A5 (shared `readCapped`)

### F-701.1 — Gemini
- [x] (2026-11-17) Approve plan for T-025 (branch `ticket/T-025`): work/tickets/T-025/plan.md — remove Figma Make and local/demo mode, dev token proxy; confirm A1–A9 (A1 title "Tủ đồ của tôi" + `lang="vi"`, A2 token file `~/.config/tudocuatui/dev-token`, A5 comment-only Dockerfile/.dockerignore edits)
- [x] (2026-11-17) Approve plan for T-026 (branch `ticket/T-026`): work/tickets/T-026/plan.md — `maxTokenAge` 900 → 43200 (D46); confirm A1 (SPA keeps 12 h token cache: password reset / sign-out elsewhere seen after up to 12 h), A2 (M-29 after T-026 is deployed), A3 (code constant)
- [ ] **M-27 (optional) — Real-key Gemini smoke test** (after a release containing F-701.1 is deployed): in Settings choose Gemini, paste a Gemini key (`AIza…`), save, press "Kiểm tra" for **each** listed model (`gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gemini-2.5-pro`; expect "Key hoạt động"; `model_unavailable` means an id is wrong or retired). Press "Kiểm tra" once with a deliberately broken key (expect the `invalid_key` message; if it says "provider unavailable" instead, tell Claude the case — a Google reason missing from the allowlist). Tagging a real photo: in identity mode a plain console `fetch("/api/ai/tag-photo")` has no bearer token and answers 401, so the end-to-end tag check waits for the F-702 UI (or run it from the app once F-702 ships). This is the only check against the real Generative Language API (`v1beta`, schema dialect, `thinkingConfig`, `finishReason`, error shape — plan A11). If the deployment restricts egress, allow `generativelanguage.googleapis.com`.

### T-025 — no Figma Make, no local mode (D44)
- [x] (2026-11-17, dropped: the `register-app` workflow only accepts `https://<sub>.mmlabs.online`; Ming chose dev proxy option C, D44) ~~**M-28 — Allow sign-in from localhost**~~ (blocked T-025): in org-admin-api production, add the origin
      `http://localhost:5173` to app `tudocuatui` (keep `https://tudocuatui.mmlabs.online`). Actions →
      `ops-org-admin-api`, the command that updates an app's origins (or `register-app` again with both origins, if
      that is how updates work there). After T-025, local development signs in from that origin; without it `pnpm dev`
      stops at the sign-in screen. Risk: any page served on your own `localhost:5173` can request TuDo tokens for a
      signed-in account; accept or decline here.

### T-026 / org-admin-api USR-13 — 12-hour access tokens (D46)
- [ ] **M-29 — Turn on 12-hour tokens in Identity** (after org-admin-api USR-13 is merged and released **and T-026 is deployed to production**, A2): in the
      deployment repo, set `ACCESS_TOKEN_TTL_SECONDS=43200` for org-admin-api and redeploy it. Check: a fresh
      `scripts/dev-token.sh` prints `expires_in 43200`. Without T-026 deployed too, TuDo rejects tokens older than
      15 minutes.

### F-602 — JSON backup and restore
- [x] **M-30 — Approve plan for F-602 (slice F-602.1, server, High tier):** `work/tickets/F-602/plan.md` (on branch `ticket/F-602`). Check the 8 defaults under "Needs Ming's decision"; write "Plan approved" under *Notes / answers from Ming* in the ticket or tell Annie.
- [x] **M-31 — Approve plan for F-704.2**: work/tickets/F-704.2/plan.md (weather in outfit suggestions; touches server/**).
- [x] **M-32 — Approve plan for F-704.3** (server slice; client slice becomes F-704.4): work/tickets/F-704.3/plan.md (touches server/**).
- [x] **M-33 — Approve plan for T-028.1** (Identity verifier hardening): work/tickets/T-028.1/plan.md (touches server/**).
- [x] **M-34 — Approve plan for T-028.2** (cross-tab session, proactive renewal, sign-out warning): work/tickets/T-028.2/plan.md (touches src/features/auth/**). Approve assumptions A1–A6.
- [x] **M-35 — Approve plan for T-028.3** ("Tiếp tục với {email}" list + verify screen): work/tickets/T-028.3/plan.md (touches src/features/auth/**). Approve assumptions A1–A7.
- [x] **M-36 — Approve plan for T-028.4** (GET /api/auth/me): work/tickets/T-028.4/plan.md (touches server/**). Approve assumptions A1–A5.
- [x] **M-37 — Approve plan for BUG-007** (sign-out clears only the departing account): work/tickets/BUG-007/plan.md (touches src/features/auth/**).
- [x] (2026-11-23) **M-38 — Approve plan for BUG-008** (stale "Tiếp tục với" list): work/tickets/BUG-008/plan.md (touches src/features/auth/**). Approve assumptions B1–B3.

### BUG-010 — Password autofill into the AI key field
- [ ] **M-39 — Browser checks after BUG-010 is released** (automation cannot see native password-manager UI). In your own Chrome and Edge, open "AI" settings and click "Dán API key": no dropdown offers the saved login. Then save a **fake** key of valid format on a non-production account or local build: no "Save password?" / "Update password?" prompt appears. If a prompt appears, **dismiss it** (accepting could overwrite the saved login) and report it.
- [ ] **M-40 — Check whether the account password was ever saved as the AI key** (v0.2.6–v0.3.1). Do this yourself; never share either value with an agent. Compare the saved `••••XXXX` hint in AI settings with the last 4 characters of the account password. On a match, treat the password as sent to Claude/Gemini: delete the AI key, **change the mmlabs Identity password**, and enter a real key again. Any other user of the app should do the same check.
- [x] (2026-12-11) **M-41 — F-705 spike inputs:** pick the 10 hard items (patterned, áo dài, dark) and provide a Gemini test key and a Claude API key (D58: OpenAI dropped) (never in chat, tickets or files). Score the stickers blind (D54, OQ-8). — **2026-12-08 (Ming):** test keys for Gemini and OpenAI are ready (entered via the secure form when the spike starts); the 10 photos will be attached in chat (kept in the session scratchpad only, never committed). — **2026-12-11:** keys in place (Claude key as `F705_ANTHROPIC_KEY`); new set of 10 photos attached; blind scoring waived (Ming closed F-705 without scoring, chose the OpenAI 3D try-on direction).
- [x] (2026-12-12, recorded as D59) **M-57 — Decide the F-705 outcome (replaces D58):** record a new decision in `work/decisions.md`: provider OpenAI (`gpt-image-2.6-flare`, /v1/images/edits) for 3D character try-on renders per outfit; before any user photo goes to OpenAI, confirm the account's data-use/retention terms (D54, incl. abuse-monitoring retention) and set a spend cap; decide face handling (crop/blur in browser, garment-only rule, or explicit notice), the per-outfit cache key and render storage, the credit price per render (D53, ~$0.04–0.05), and notice wording naming OpenAI. Then update feature-list F-705/F-708/F-709/F-710 wording and have F-708/F-709 re-planned. Evidence: work/tickets/F-705/result.md, security-review.md.
- [x] **M-59 — Approve plan for F-711.1** (render storage): work/tickets/F-711.1/plan.md (touches db/migrations/**, server/**). Confirm the size rule: 400 KiB code cap, 1 MiB DB backstop.
- [x] **M-60 — Cache-key source for F-711.4 (plan A1, amends D59(4) if (c)):** (a) add a `sha256` column to `item_photos` (new High migration ticket); (b) hash on demand in F-711.4 (Drive download per photo per request); (c) use the immutable photo ids (a replace always makes a new id; re-uploading identical pixels misses the cache). Proposed default: (c).
- [x] **M-61 — Approve plan for F-711.2** (OpenAI image adapter): work/tickets/F-711.2/plan.md (touches server/**, db/migrations/**). Defaults built unless overridden: A1 WebP/JPEG output is an assumption, checked in the live docs before the key is set; A2 kind migration ships in F-711.2; A3 price row with 2026-12-08 rates now; A4 ceiling 10k image-in / 1k text-in / 1.6k out (~$0.133 per render, ~150 renders per $20 cap); A5 fixed prompt + server slot labels; A6 429 insufficient_quota → key_forbidden; A7 moderation/other 400 → provider_unavailable (charged); A8 webp, compression 75.
- [x] **M-62 — Approve plan for F-711.3** (character references): work/tickets/F-711.3/plan.md (touches server/**, db/migrations/**). Defaults built unless overridden: A1 key `id-vN`, final choice in the F-711.4 plan; A2 `/v1/images/generations` covered by D59(9), so Ming's terms and price checks also cover this endpoint; A3 new spend kind `character_ref` (~$0.053); A4 ids `nu`/`nam` and the description text in the plan; A5 keep old files after a replace; A6 API only (owner calls it from the browser console); A7–A10 as in the plan.
- [x] **M-63 — Approve plan for F-711.4** (render route): work/tickets/F-711.4/plan.md (touches server/**). Defaults built unless overridden: A1 full D59(4) key, normal tap returns the newest ready render for the same photos + character (any version, flagged stale), redraw uses a derived key; A2 notice gate UI-only (F-711.6); A3 active items only; A4 Drive failure after the call → provider_unavailable + render_store_failed log; A5 superseded renders deleted after a successful redraw; A6–A12 as in the plan (rate limit 20/day per user, 200 global); A13 F-711.5 planner adds a GET lookup so F-711.6 can show the cost; A14 one ticket, no split.
- [x] **M-64 — Approve plan for F-711.5** (serve and clean up renders): work/tickets/F-711.5/plan.md (touches server/**). Defaults built unless overridden: A1 AC3 met at helper level (`deleteAllRendersOn`; F-104 calls it later; F-104 text in the feature list still describes Supabase); A2 pre-tap cost lookup + credit flags move to a new F-711.5.1; A3 stale rows reported only; A4 orphan sweep + its migration move to a new F-711.5.2 (land before the OpenAI key is set); A5 no lease-expiry guard in completeRender (follow-up); A6 copy the serve helper (extraction later); A7 path `/api/renders/:id`, reuse photo error codes, archiving keeps renders. Approving also creates F-711.5.1 and F-711.5.2 and makes F-711.6 depend on F-711.5 + F-711.5.1.
- [ ] **M-65 — Rewrite F-104 (account deletion) for the Node API** in `docs/feature-list.md`: the text still describes a Supabase Edge Function. Add render deletion (`deleteAllRendersOn` from F-711.5) to its scope (F-711.5 A1).
- [x] **M-66 — Approve plan for F-711.5.1** (render cost lookup and try-on credit flags): work/tickets/F-711.5.1/plan.md (touches server/**). Defaults built unless overridden: A1 `credits.costs.outfit_render` + `credits.render: { provider, capReached }` (top-level `provider`/`capReached` stay the text provider); A2 fix `spend.capReached` for OpenAI with an optional `kind`; A3 lookup shows price, not availability; A4 no `redraw` parameter; A5 no own rate limit; A6 reuse existing error codes.
- [x] **M-67 — Approve plan for F-711.5.2** (render orphan sweep): work/tickets/F-711.5.2/plan.md (touches server/**, db/migrations/**). Defaults built unless overridden: A1 AC5 reworded to Postgres behaviour (INSERT 42501, UPDATE/DELETE 0 rows); A2 refuse guard as photo-sweep; A3 files with any row kept, long-expired pending rows reported; A4 root/mismatched files kept and reported; A5 item_photos read under `photo-sweep`; A6 always-readable tables expected in the RLS test; A7 grace 30–43200 min, default 60; A8 3 documenting ALLOW entries; A9 helpers copied, not shared; A10 migration `20261213120000`; A11 no split; A12 add "F-711.5.2 merged + clean production dry-run" to the OpenAI-key preconditions.
- [ ] **M-68 — After F-711.5.2 merges:** apply migration `20261213120000_render_sweep_read` with the usual `migrate` step, then run the render sweep dry-run on the home server (`docker compose -p tudocuatui -f apps/tudocuatui/compose.yml --env-file apps/tudocuatui/release.env exec tudocuatui node server/render-sweep.js`). Expect `candidates 0` and exit 0. This is D59(2)(d), required before the OpenAI shared key is set. Scheduling the sweep is a follow-up in the deployment repo.
- [ ] **M-69 — Before the release with F-712.2 (suggestions on Claude, D62(8)):** leave `TUDO_CLAUDE_SUGGEST_READY` unset until every step below is done (D63): Claude is then not used for suggestions, as primary or fallback, whatever `TUDO_SUGGEST_PROVIDER` says. Steps: confirm the Claude shared key is on a paid tier whose terms exclude training on inputs (D54); set an Anthropic console spend cap within the $20/month budget (D53); confirm the live `claude-sonnet-5-5` and `gemini-3.8-flash` prices match `server/ai/spendPrices.js`; set `TUDO_SUGGEST_PROVIDER=claude` (or `gemini`) in the home-server release env. **Last step:** set `TUDO_CLAUDE_SUGGEST_READY=1` in the release env, restart, and check the start log no longer shows `claude suggestions off`.
- [x] (2026-12-13) **M-71 — Approve plan for F-712.1** (style-first outfit suggestions): work/tickets/F-712.1/plan.md (touches server/**). Defaults built unless overridden: A1 non-neutral = distinct colour ids outside the 7 neutrals and `hoatiet`, patterned = has `hoatiet`; A2 pool seed = UTC+7 day + shuffle count (keeps the same-day cache hitting); A3 `SUGGEST_CACHE_VERSION` 1 → 2; A4 `loadSuggestCandidates` stops loading wear columns; A5 rule-based fallback to today's pairing when no pair passes; A6 prompt text as in plan step 3, provider-neutral, no price change; A7 rebase with F-711.6.3 expected; A8 legacy free-text colours count as non-neutral client-side; A9 no split (~350–450 lines).
- [x] (2026-12-13) **M-74 — Approve plan for F-712.2** (suggestion provider switch with fallback): work/tickets/F-712.2/plan.md (touches server/**). Defaults built unless overridden: A1 credits route unchanged, follow-up; A2 unreadable primary key = missing → fallback; A3 invalid_key/key_forbidden/model_unavailable do not fall back; A4 log adds `primaryCode`; A5 fallback hitting the cap → `ai_cap_reached`, refund; A6 ~190–205 Claude suggestions/month under the $20 cap (was ~1,000; superseded: suggest ceiling is now 26,000 input tokens, see F-712.2 impl-log Attempt 3); A7 no fallback after client disconnect; A8 both keys read per tap; A9 exact lowercase env value; A10 test harness defaults to gemini; A11 keep the Claude key unstored until M-69; A12 Claude 400/529 mapping unchanged, follow-up; A13 F-1201.1 default price 3; A14 file overlaps with F-712.3 / F-1201.1; A15 cache key has no provider; A16 no split.
- [ ] **M-75 — After F-712.2 merges, before deploying it:** apply migration `20261213170000_ai_config_suggest_price` with the usual `migrate` step (sets `ai_config.price_suggest` to 3 where it is still 1, D62(5)). Until it is applied, suggestions still charge 1 credit.
- [x] (2026-12-13) **M-76 — Approve plan for F-712.3** (dominant colour picker): work/tickets/F-712.3/plan.md (touches server/**). Defaults built unless overridden: A1 server rejects `hoatiet`; A2 "Tự do" reset chip; A3 at 3 colours others disabled + hint; A4 rule cards get "Có màu bạn chọn" chip + no-match note, AI cards use the model reason; A5 picker hidden with no pickable colour; A6 pool order: cold/summer, occasion-tagged, then colour, then seeded shuffle; A7 no persistence, no reset on occasion change, survives shuffle; A8 no migration (colours in the fingerprint hash); A9 no cache version bump; A10 ceiling only moves if the worst case moves (≤ 32,000); A11 main pieces only; A12 `colors: []` is 400, duplicates deduped; A13 colours sorted by id; A14 picker colours not narrowed by season/weather/occasion; A15 legacy free-text colours never match.
- [x] (2026-12-14) **M-80 — Approve plan for BUG-018** (same accessory in every outfit): work/tickets/BUG-018/plan.md (touches server/**). Defaults built unless overridden: A1 client dedupe in `toAiOutfits` too; A2 earliest kept outfit keeps the accessory; A3 suggest input ceiling may rise if the exact-ceiling test needs it (≤ 32,000; credits stay 3); A4 reasons not edited; A5 cache version 2→3 (one fresh 3-credit call for a same-day cached answer); A6 rule outfits may go without an accessory; A7 repeated accessory removed before the style check.
- [x] (2026-12-14) **M-81 — Approve plan for BUG-019** (try-on mixes pieces across photos, invents a bag): work/tickets/BUG-019/plan.md (touches server/**). Defaults built unless overridden: A1 `category` replaces `slot`; A2 label and base-prompt wording as in the plan (tests pin it); A3 "Show every garment, including shoes" becomes "Show every named piece"; A4 the "ignore everything else" rule once in the base prompt; A5 set / áo dài mean both pieces of that item; A6 `RENDER_STYLE_VERSION` 1→2, old renders stale, redrawn only on tap; A7 no live model run, Ming redraws the reported outfit after deploy (tote stays "not shown" until T-040).
- [x] (2026-12-14) **M-82 — Approve plan for T-040** (draw accessories in try-on renders, D64): work/tickets/T-040/plan.md (touches server/** and db/migrations/**). Defaults built unless overridden: A1 a new migration `20261214140000_tryon_renders_five_photos` widens `tryon_renders.photo_ids` from 1–4 to 1–5 (Ming applies it after merge, before deploy); A2 `checkRenderMeta` limit 4→5; A3 build now, Ming confirms before release that OpenAI images/edits for the render model accepts 6 input images (~10.4 MiB request); A4 new base prompt text (no longer says to ignore bags/accessories); A5 accessory label wording per the BUG-019 template; A6 render spend ceilings 12,000 image / 1,500 text tokens (estimate $0.133→$0.1515 per render, credits stay 13); A7 `RENDER_STYLE_VERSION` 2→3 (old renders stale; outfits with an accessory are a cache miss at 13 credits); A8 migration timestamp renamed if another branch lands a later one first.
- [ ] **M-83 — After T-040 merges, before deploying it (D64):** (1) confirm the OpenAI images/edits endpoint for `gpt-image-2.6-flare` accepts 6 input images and a ~10.4 MiB request body; (2) apply migration `20261214140000_tryon_renders_five_photos` with the usual `migrate` step before the new image serves renders; (3) after deploy, redraw the BUG-019 outfit and check the grey striped tote appears; (4) check the render's console cost is at most $0.1515 (else raise the per-image spend figure).
- [x] (2026-12-29) **M-84 — Approve plan for BUG-020** (render route DB tests fail at random on CI): work/tickets/BUG-020/plan.md (touches server/**, test file only). Default built unless overridden: a short, uncharged `ai_busy` right after a render stays accepted product behaviour.
- [x] (2026-12-29) **M-85 — Approve plan for F-501** (back-dated wear): work/tickets/F-501/plan.md (touches server/**). Defaults built unless overridden: 1 "−1" still removes the latest wear, so it cannot undo a wrong earlier date (fix later, with F-204); 2 "Mặc hôm nay" keeps the device date, "Chọn ngày" uses the Vietnam date; 3 the server keeps its ±1 day tolerance for "Mặc hôm nay"; 4 no limit in the past, days before the purchase date allowed; 5 success message "Đã ghi nhận mặc ngày dd/mm/yyyy"; 6 today can be picked in "Chọn ngày".
- [x] (2026-12-29) **M-86 — Approve plan for F-1001** (installable PWA): work/tickets/F-1001/plan.md (touches server/static.js and scripts/check-image.sh). Defaults built unless overridden: 1 icon = the in-app orange shirt, also replacing the favicon; 2 "Có bản mới" notice with "Tải lại" / "Để sau", never an automatic reload; 3 iOS shows its plain launch screen; 4 the Android splash is always light cream; 5 the first PWA release cannot be undone by an image rollback alone: recovery is a new self-destroying release, which reloads open tabs.
- [ ] **M-58 — Revoke or rotate the F-705 spike keys:** OpenAI and Gemini network secrets and the `F705_ANTHROPIC_KEY` variable on environment TuDoCuaTui (unless one is promoted under M-57).
- [x] (2026-12-11, cancelled: Ming keeps the free tier; spike runs Claude SVG only) **M-56 — Enable billing for the F-705 Gemini key:** the key's Google Cloud project is still on the free tier (2026-12-11: `gemini-nano-banana-2.1` → 429, free-tier limit 0, second time). Link a billing account to that project (AI Studio → API keys → project → Set up billing) or replace the network secret for `generativelanguage.googleapis.com` with a key from a paid project. Optional: allow host `ai.google.dev` so the live Gemini price can be read. Then `/run F-705`.
- [x] (2026-12-11) **M-55 — Add the F-705 keys** (environment **TuDoCuaTui**, created 2026-12-11): Settings → Network secrets → add host `generativelanguage.googleapis.com`, header `x-goog-api-key`, value = the Gemini key (billing enabled); and Environment variables → `ANTHROPIC_API_KEY` = a Claude API key (D58; network secrets cannot be saved for Anthropic hosts). Start a new session on that environment so the variable is loaded. The secure form Claude can open cannot save this header, so it has to be added there by hand. Then tell Claude to resume `/run F-705`.
- [x] (2026-12-08) **M-42 — Shared-key provider setup (before F-706.4):** put the shared provider account on a paid tier whose terms exclude training on inputs (D54) and set a provider-console spend cap at or below $20/month (D53). — **Done (Ming, confirmed 2026-12-08).**
- [x] **M-43 — Approve plan for F-706.1** (credit ledger): work/tickets/F-706.1/plan.md (touches server/**, db/migrations/**). Approve assumptions A1–A7 (existing-account snapshot, pending welcome, monthly for new accounts, terminal op keys, no commit after expiry).
- [x] (2026-11-22) **M-44 — Approve plan for F-706.2** (spend meter and price table): work/tickets/F-706.2/plan.md (touches server/**, db/migrations/**). Approve assumptions A1–A12 (cap as code constant, ai_cap_reached 503, no-charge list, all six models priced, pessimistic estimates).
- [ ] **M-45 — Recheck AI prices before the F-706.4 release:** compare the price table in `server/ai/spendPrices.js` (F-706.2) with the live Gemini and Anthropic pricing pages and bump `PRICE_VERSION` if anything changed (D53). — **2026-12-08 check (Claude):** Claude prices match the live page (Haiku 5.5 $0.10/$0.50, Sonnet 5.5 $2/$10, Opus 5.5 $4/$20). Gemini: `gemini-2.5-flash-lite` matches ($0.10/$0.40). **`gemini-2.5-flash` and `gemini-2.5-pro` were shut down on 2026-12-01**: requests are routed to `gemini-3.5-flash-lite` ($0.30/$2.50, same as our flash row) and `gemini-3.8-flash` ($0.75/$3.75 until 2026-12-31, then $1.50/$7.50; our pro row has $1.25/$10 → input too low from 2027). Google lists breaking changes for Gemini 3 (no `temperature`, `thinking_budget` → `thinking_level`); our calls still send both. Follow-up: **T-033** (before the release, Ming 2026-12-08). Do not cut the release until T-033 is merged.
- [x] (2026-11-22) **M-46 — Approve plan for F-706.3** (shared AI key storage): work/tickets/F-706.3/plan.md (touches server/**, db/migrations/**). Approve assumptions A1–A4 (providers claude/gemini/openai, model list checks, /api/admin/ai-keys path, app-v1 crypto format).
- [x] (2026-11-23) **M-47 — Approve plan for T-029** (cross-tab sign-out): work/tickets/T-029/plan.md (touches src/features/auth/**). Approve assumptions A1–A6 ("Dùng tài khoản khác" broadcasts, retry signs out re-signed-in tabs, localStorage.clear() ignored, plain notice in other tabs, warning text unchanged, go ahead before BUG-008).
- [x] **M-48 — Approve plan for T-031** (auth and server tidy-ups): work/tickets/T-031/plan.md (touches server/**, src/features/auth/**). Decide: (1) narrow `ownerSub` also in `server/app.js` `createApp` plus type annotations in 4 test files (default; no runtime change) vs. only `me.js` plus a cast at `api.js:149`; (2) "remove the banner" = remove the resend button and resend notices only, keep the `email_unverified` error text (default). Implement only after T-029 is merged. — **Done 2026-12-07 (Ming): approved with defaults (1) and (2).**
- [x] (2026-11-23) **M-49 — Approve plan for F-706.5** (owner-only admin API for grants, credits, approvals and spend): work/tickets/F-706.5/plan.md (touches server/**, db/migrations/**). Approve assumptions A1–A12 (approve uses stored welcome amount, manual credits only to known user ids, requestKey required, guard trigger, ids-only pending list, spend = status(), 403 on every /api/admin path, users can no longer change their own credits).
- [x] (2026-11-24) **M-50 — Answer the F-706.7 blocking questions** (user credit UI): work/tickets/F-706.7/plan.md, 7 questions with defaults (credits endpoint built in F-706.4 as `GET /api/ai/credits`; codes `credits_exhausted`/`welcome_pending` 402, reuse `ai_cap_reached` 503; F-706.7 depends on F-706.4 and ships in the same release; keep a "Xoá key cũ" row while `hasKey`; read-only credit panel replaces the settings modal; split F-706.7.1/.2). Also: may F-706.4 start now with M-42 required only before release?
- [x] (2026-11-24) **M-51 — Approve plan for F-706.4** (shared-key cutover, credits, cap): work/tickets/F-706.4/plan.md (touches server/**, db/migrations/**). Approve assumptions A1–A14 (Idempotency-Key required, model constant gemini-2.5-flash, expired reservation → refund + 502, "existing" = has data at the release migration, main has no AI for non-owners until release). Confirm before release: A3 (D54 notice also before the first shared-key photo fill, built in F-706.7) and A6 (pending accounts may spend their 60 monthly credits). Approve the split: new ticket F-706.9 `GET /api/ai/credits` (F-706.7 then depends on it).
- [x] (2026-12-01) **M-52 — Approve plan for F-706.6** (owner admin screen, slice 1): work/tickets/F-706.6/plan.md (no High path touched; gate set at ticket creation). Approve: (1) split — this slice = owner wiring, header button, shared-key set/replace/test (hint only) and monthly spend; grants, welcome approvals and manual credits move to new ticket F-706.6.2; (2) key rows for claude, gemini and openai (server accepts all three); (3) no delete-key button; (4) a 403 from an admin call shows the owner-only message and never signs out. For F-706.6.2: manual credits by UUID field + "Tài khoản của tôi" + per pending row (default), approve by id without email (default).

### F-706.8 — BYOK ciphertext purge (irreversible)
- [ ] **M-53 — Merge F-706.8 only after the F-706.4 + F-706.7 release is live** and the shared key is confirmed there (batch 2026-12-07-2, Q3). After its deploy, check that no BYOK key is left: `select count(*) from ai_settings where key_ciphertext is not null or key_hint is not null` returns 0.
- [ ] **M-54 — Backup retention after the F-706.8 deploy** (Q6): confirm that pre-deploy and nightly dumps older than 30 days after that deploy are gone (they still hold BYOK ciphertext the live KEK can open). Optional follow-up: rotate the KEK (re-seal the shared app keys) once they are gone.

### E12 — Admin console
- [ ] **M-70 — Create the Identity role `tudocuatui:admin`** for the `tudocuatui` app in mmlabs Identity (org-admin), grant it to the accounts that should be admin, and confirm it appears in the access token's `roles` claim (D60). Needed before F-1200 is useful in production; not needed to build or merge it.
- [ ] **M-72 — After F-1202 merges:** apply migration `20261213140000_admin_audit` with the usual `migrate` step before deploying a build that contains F-1202 (admin writes fail closed without the table).
- [ ] **M-73 — After F-1201.1 merges:** apply migration `20261213160000_ai_config` with the usual `migrate` step before deploying a build that contains F-1201.1 (every paid AI route fails closed without the `ai_config` row). Before ever setting a price to 0, consider a per-user limit (one user could spend the whole monthly cap; security review note).
- [ ] **M-77 — After F-1201.4 merges:** apply migration `20261213180000_ai_config_audit` with the usual `migrate` step (after M-73 and M-75) before deploying a build that contains F-1201.4 (admin AI-config writes fail closed without it). Then, as owner: `GET /api/admin/ai-config` and one test `PUT` (e.g. same values, or lower the cap and restore it), and check the `ai_config.updated` row in the audit screen.
- [ ] **M-78 — After F-1203.1 merges:** apply migration `20261214120000_accounts` with the usual `migrate` step before deploying a build that contains F-1203.1 (`/api/auth/me` fails open without it, but the admin account list needs it). It backfills existing accounts (email empty until each person opens the app). Note: email is now stored personal data (D61); the `accounts` table is not part of backup/restore. Then, as owner, open the admin account list and check counts look right.
- [ ] **M-79 — After F-1204.1 merges:** apply migration `20261214130000_account_deletions` with the usual `migrate` step (after M-78) before deploying a build that contains F-1204.1. Then check the server log shows the account-deletion runner `started` line, and run `node server/account-deletion.js` (dry-run by default) once to see `0 due`. Deploy order for this batch: M-78, then M-79, then F-1204.2.
