BEGIN;
ALTER TABLE irbiam_identity.account DROP CONSTRAINT account_role_check;
ALTER TABLE irbiam_identity.account ADD CONSTRAINT account_role_check CHECK(role IN ('MASTER_ADMIN','RISK_REPORTER','RISK_VALIDATOR','ACCOUNTING','ACCOUNTING_REVIEWER','AUDITOR','CAE','BOARD_REVIEWER','AUDITEE','VIEWER','COMPLIANCE_REVIEWER','QA_REVIEWER'));
CREATE TABLE irbiam.readiness_evidence(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),release_ref text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('CONTROL','UAT','MATURITY','GATE')),
 item_code text NOT NULL,result text NOT NULL CHECK(result IN ('PASS','FAIL','NOT_RUN','SCORE')),
 rating integer,critical boolean NOT NULL DEFAULT false,evidence_ref text NOT NULL,notes text NOT NULL,
 maker_id uuid NOT NULL,checker_id uuid,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','ACCEPTED')),
 created_at timestamptz NOT NULL DEFAULT now(),accepted_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,release_ref,kind,item_code),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),
 FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((kind='MATURITY' AND result='SCORE' AND rating BETWEEN 1 AND 5 AND rating IS NOT NULL) OR (kind<>'MATURITY' AND result<>'SCORE' AND rating IS NULL)),
 CHECK((status='DRAFT' AND checker_id IS NULL AND accepted_at IS NULL) OR(status='ACCEPTED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND accepted_at IS NOT NULL)));
ALTER TABLE irbiam.readiness_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE irbiam.readiness_evidence FORCE ROW LEVEL SECURITY;
CREATE POLICY entity_scope ON irbiam.readiness_evidence USING(entity_id=nullif(current_setting('irbiam.entity_id',true),'')::uuid) WITH CHECK(entity_id=nullif(current_setting('irbiam.entity_id',true),'')::uuid);
GRANT SELECT,INSERT ON irbiam.readiness_evidence TO irbiam_app;
GRANT UPDATE(status,checker_id,accepted_at) ON irbiam.readiness_evidence TO irbiam_app;
CREATE FUNCTION irbiam.guard_readiness() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF TG_OP='INSERT' THEN IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'draft evidence required' USING ERRCODE='23514'; END IF;
 ELSE IF OLD.status<>'DRAFT' OR NEW.status<>'ACCEPTED' THEN RAISE EXCEPTION 'invalid evidence transition' USING ERRCODE='23514'; END IF; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER readiness_guard BEFORE INSERT OR UPDATE ON irbiam.readiness_evidence FOR EACH ROW EXECUTE FUNCTION irbiam.guard_readiness();
COMMIT;
