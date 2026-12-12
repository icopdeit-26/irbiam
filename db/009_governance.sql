BEGIN;
CREATE TABLE irbiam.strategic_objective(entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),code text NOT NULL,name text NOT NULL,description text NOT NULL,PRIMARY KEY(entity_id,id),UNIQUE(entity_id,code),FOREIGN KEY(entity_id) REFERENCES irbiam.entity(id));
CREATE TABLE irbiam.business_process(entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),code text NOT NULL,name text NOT NULL,org_id uuid NOT NULL,au_id uuid NOT NULL,PRIMARY KEY(entity_id,id),UNIQUE(entity_id,code),FOREIGN KEY(entity_id,org_id) REFERENCES irbiam.organization_unit(entity_id,id),FOREIGN KEY(entity_id,au_id) REFERENCES irbiam.auditable_unit(entity_id,id));
CREATE TABLE irbiam.regulatory_reference(entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),code text NOT NULL,title text NOT NULL,classification text NOT NULL CHECK(classification IN ('REGULATORY','PROFESSIONAL','GUIDANCE','PRACTICE','INTERNAL_POLICY')),official_url text NOT NULL CHECK(official_url LIKE 'https://%'),obligation text NOT NULL,applicability text NOT NULL,verification_status text NOT NULL DEFAULT 'UNVERIFIED' CHECK(verification_status IN ('UNVERIFIED','VERIFIED')),verified_by uuid,verified_at timestamptz,maker_id uuid NOT NULL,PRIMARY KEY(entity_id,id),UNIQUE(entity_id,code),FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,verified_by) REFERENCES irbiam_identity.account(entity_id,id),CHECK((verification_status='UNVERIFIED' AND verified_by IS NULL AND verified_at IS NULL) OR (verification_status='VERIFIED' AND verified_by IS NOT NULL AND verified_by<>maker_id AND verified_at IS NOT NULL)));
ALTER TABLE irbiam_identity.account DROP CONSTRAINT account_role_check;
ALTER TABLE irbiam_identity.account ADD CONSTRAINT account_role_check CHECK(role IN ('MASTER_ADMIN','RISK_REPORTER','RISK_VALIDATOR','ACCOUNTING','ACCOUNTING_REVIEWER','AUDITOR','CAE','BOARD_REVIEWER','AUDITEE','VIEWER','COMPLIANCE_REVIEWER'));
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['strategic_objective','business_process','regulatory_reference'] LOOP
 EXECUTE format('ALTER TABLE irbiam.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE irbiam.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY entity_scope ON irbiam.%I USING (entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid) WITH CHECK(entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid)',t);
END LOOP; END $$;
GRANT SELECT,INSERT ON irbiam.strategic_objective,irbiam.business_process,irbiam.regulatory_reference TO irbiam_app;
GRANT UPDATE(verification_status,verified_by,verified_at) ON irbiam.regulatory_reference TO irbiam_app;
CREATE FUNCTION irbiam.guard_regulatory() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF TG_OP='INSERT' THEN IF NEW.verification_status<>'UNVERIFIED' THEN RAISE EXCEPTION 'unverified initial reference required' USING ERRCODE='23514'; END IF;
 ELSE IF OLD.verification_status<>'UNVERIFIED' OR NEW.verification_status<>'VERIFIED' THEN RAISE EXCEPTION 'invalid verification transition' USING ERRCODE='23514'; END IF; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER regulatory_guard BEFORE INSERT OR UPDATE ON irbiam.regulatory_reference FOR EACH ROW EXECUTE FUNCTION irbiam.guard_regulatory();
COMMIT;
