BEGIN;
ALTER TABLE irbiam_identity.account DROP CONSTRAINT account_role_check;
ALTER TABLE irbiam_identity.account ADD CONSTRAINT account_role_check CHECK(role IN ('MASTER_ADMIN','RISK_REPORTER','RISK_VALIDATOR','ACCOUNTING','ACCOUNTING_REVIEWER','AUDITOR','CAE','VIEWER'));
CREATE TABLE irbiam.recovery(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),event_id uuid NOT NULL,
 reference text NOT NULL,amount_idr numeric(24,0) NOT NULL CHECK(amount_idr>0),
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED')),
 maker_id uuid NOT NULL,checker_id uuid,created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,reference),
 FOREIGN KEY(entity_id,event_id) REFERENCES irbiam.risk_event(entity_id,id),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),
 FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='DRAFT' AND checker_id IS NULL AND approved_at IS NULL) OR
 (status='APPROVED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND approved_at IS NOT NULL)));
CREATE INDEX recovery_event_status ON irbiam.recovery(entity_id,event_id,status);
ALTER TABLE irbiam.recovery ENABLE ROW LEVEL SECURITY;
ALTER TABLE irbiam.recovery FORCE ROW LEVEL SECURITY;
CREATE POLICY entity_scope ON irbiam.recovery USING(entity_id=nullif(current_setting('irbiam.entity_id',true),'')::uuid) WITH CHECK(entity_id=nullif(current_setting('irbiam.entity_id',true),'')::uuid);
GRANT SELECT,INSERT ON irbiam.recovery TO irbiam_app;
GRANT UPDATE(status,checker_id,approved_at) ON irbiam.recovery TO irbiam_app;
CREATE FUNCTION irbiam.guard_recovery() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE gross numeric; total numeric;
BEGIN
 -- Serialize approvals per loss event, including competing recovery transactions.
 SELECT gross_idr INTO gross FROM irbiam.risk_event WHERE entity_id=NEW.entity_id AND id=NEW.event_id AND status='VALIDATED' AND event_type='LOSS' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'validated loss required' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'recovery must begin as draft' USING ERRCODE='23514'; END IF;
 ELSE
  IF OLD.status<>'DRAFT' OR NEW.status<>'APPROVED' OR NEW.entity_id<>OLD.entity_id OR NEW.event_id<>OLD.event_id OR NEW.amount_idr<>OLD.amount_idr OR NEW.maker_id<>OLD.maker_id OR NEW.reference<>OLD.reference THEN RAISE EXCEPTION 'invalid recovery transition' USING ERRCODE='23514'; END IF;
  SELECT coalesce(sum(amount_idr),0) INTO total FROM irbiam.recovery WHERE entity_id=NEW.entity_id AND event_id=NEW.event_id AND status='APPROVED';
  IF total+NEW.amount_idr>gross THEN RAISE EXCEPTION 'recovery exceeds gross loss' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER recovery_guard BEFORE INSERT OR UPDATE ON irbiam.recovery FOR EACH ROW EXECUTE FUNCTION irbiam.guard_recovery();
COMMIT;
