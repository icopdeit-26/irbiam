BEGIN;
CREATE ROLE irbiam_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE SCHEMA irbiam_identity;
REVOKE ALL ON SCHEMA irbiam_identity FROM PUBLIC;
CREATE TABLE irbiam_identity.account(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entity_id uuid NOT NULL REFERENCES irbiam.entity(id),
 username text NOT NULL UNIQUE CHECK(username=lower(username)), password_hash text NOT NULL,
 role text NOT NULL CHECK(role IN ('MASTER_ADMIN','RISK_REPORTER','RISK_VALIDATOR','ACCOUNTING','AUDITOR','CAE','VIEWER')),
 active boolean NOT NULL DEFAULT true, UNIQUE(entity_id,id));
CREATE TABLE irbiam_identity.session(
 token_hash text PRIMARY KEY, account_id uuid NOT NULL REFERENCES irbiam_identity.account(id),
 expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX session_expiration ON irbiam_identity.session(expires_at);
ALTER TABLE irbiam.risk_event ADD COLUMN status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','VALIDATED')),
 ADD COLUMN maker_id uuid, ADD COLUMN validator_id uuid, ADD COLUMN validated_at timestamptz,
 ADD FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),
 ADD FOREIGN KEY(entity_id,validator_id) REFERENCES irbiam_identity.account(entity_id,id),
 ADD CONSTRAINT event_actor_check CHECK(maker_id IS NOT NULL AND
 ((status='DRAFT' AND validator_id IS NULL AND validated_at IS NULL) OR
 (status='VALIDATED' AND validator_id IS NOT NULL AND maker_id<>validator_id AND validated_at IS NOT NULL))) NOT VALID;
CREATE TABLE irbiam.activity_log(
 entity_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
 actor_id uuid NOT NULL, action text NOT NULL, object_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(entity_id,id),
 FOREIGN KEY(entity_id,actor_id) REFERENCES irbiam_identity.account(entity_id,id));
ALTER TABLE irbiam.activity_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE irbiam.activity_log FORCE ROW LEVEL SECURITY;
CREATE POLICY entity_scope ON irbiam.activity_log USING(entity_id=nullif(current_setting('irbiam.entity_id',true),'')::uuid) WITH CHECK(entity_id=nullif(current_setting('irbiam.entity_id',true),'')::uuid);
GRANT USAGE ON SCHEMA irbiam,irbiam_identity TO irbiam_app;
GRANT SELECT ON irbiam_identity.account TO irbiam_app;
GRANT SELECT,INSERT,DELETE ON irbiam_identity.session TO irbiam_app;
GRANT SELECT ON irbiam.entity,irbiam.organization_unit,irbiam.auditable_unit,irbiam.risk,irbiam.control,irbiam.risk_event,irbiam.gl_reconciliation,irbiam.outbox,irbiam.activity_log TO irbiam_app;
GRANT INSERT ON irbiam.organization_unit,irbiam.auditable_unit,irbiam.risk,irbiam.control,irbiam.risk_event,irbiam.gl_reconciliation,irbiam.outbox,irbiam.activity_log TO irbiam_app;
GRANT UPDATE(status,validator_id,validated_at) ON irbiam.risk_event TO irbiam_app;
-- Restrict GL reconciliation to validated loss events; retain original reconciliation checks.
CREATE FUNCTION irbiam.require_validated_loss() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM irbiam.risk_event WHERE entity_id=NEW.entity_id AND id=NEW.event_id AND event_type='LOSS' AND status='VALIDATED') THEN RAISE EXCEPTION 'validated loss required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER require_validated_loss BEFORE INSERT ON irbiam.gl_reconciliation FOR EACH ROW EXECUTE FUNCTION irbiam.require_validated_loss();
COMMIT;
