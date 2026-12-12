BEGIN;
-- Authentication can look up accounts before a tenant is known. Business queries cannot.
ALTER TABLE irbiam_identity.account ENABLE ROW LEVEL SECURITY;
ALTER TABLE irbiam_identity.account FORCE ROW LEVEL SECURITY;
CREATE POLICY business_account_scope ON irbiam_identity.account FOR SELECT TO irbiam_app USING(entity_id=nullif(current_setting('irbiam.entity_id',true),'')::uuid);
CREATE POLICY auth_account_scope ON irbiam_identity.account TO irbiam_auth USING(true) WITH CHECK(true);
ALTER TABLE irbiam_identity.session ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
CREATE INDEX session_account_expiry ON irbiam_identity.session(account_id,expires_at);
CREATE TABLE irbiam_identity.session_audit(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_id uuid NOT NULL REFERENCES irbiam_identity.account(id),
 action text NOT NULL CHECK(action IN ('SESSION_REVOKED','OTHER_SESSIONS_REVOKED')),
 target_session_id uuid,affected_count integer NOT NULL CHECK(affected_count>=0),
 occurred_at timestamptz NOT NULL DEFAULT now(),
 CHECK((action='SESSION_REVOKED' AND target_session_id IS NOT NULL AND affected_count=1) OR(action='OTHER_SESSIONS_REVOKED' AND target_session_id IS NULL)));
REVOKE ALL ON irbiam_identity.session_audit FROM PUBLIC;
GRANT INSERT(account_id,action,target_session_id,affected_count) ON irbiam_identity.session_audit TO irbiam_auth;
COMMIT;
