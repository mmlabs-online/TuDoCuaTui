-- F-1201.4 (D61): the AI config admin transaction ('ai-config-admin') may write admin_audit rows.
-- Expand-only; safe to apply before the code ships. Keep server/db.js ADMIN_AUDIT_WRITERS in step.
-- Manual rollback (never run automatically): the same statement without 'ai-config-admin':
--   alter policy admin_audit_insert on admin_audit
--     with check (current_setting('tudo.maintenance', true) in ('app-keys', 'credit-admin', 'character-admin'));
alter policy admin_audit_insert on admin_audit
  with check (current_setting('tudo.maintenance', true) in ('app-keys', 'credit-admin', 'character-admin', 'ai-config-admin'));
