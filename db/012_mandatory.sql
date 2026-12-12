BEGIN;
CREATE TABLE irbiam.mandatory_audit(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),au_id uuid NOT NULL,regulation_id uuid NOT NULL,
 code text NOT NULL,due_date date NOT NULL,rationale text NOT NULL,evidence_ref text NOT NULL,maker_id uuid NOT NULL,checker_id uuid,
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED')),created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,code),
 FOREIGN KEY(entity_id,au_id) REFERENCES irbiam.auditable_unit(entity_id,id),
 FOREIGN KEY(entity_id,regulation_id) REFERENCES irbiam.regulatory_reference(entity_id,id),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),
 FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='DRAFT' AND checker_id IS NULL AND approved_at IS NULL) OR(status='APPROVED' AND checker_id IS NOT NULL AND maker_id<>checker_id AND approved_at IS NOT NULL)));
ALTER TABLE irbiam.mandatory_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE irbiam.mandatory_audit FORCE ROW LEVEL SECURITY;
CREATE POLICY entity_scope ON irbiam.mandatory_audit USING(entity_id=nullif(current_setting('irbiam.entity_id',true),'')::uuid) WITH CHECK(entity_id=nullif(current_setting('irbiam.entity_id',true),'')::uuid);
GRANT SELECT,INSERT ON irbiam.mandatory_audit TO irbiam_app;
GRANT UPDATE(status,checker_id,approved_at) ON irbiam.mandatory_audit TO irbiam_app;
CREATE INDEX mandatory_due ON irbiam.mandatory_audit(entity_id,due_date,au_id) WHERE status='APPROVED';
CREATE FUNCTION irbiam.guard_mandatory() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM irbiam.regulatory_reference WHERE entity_id=NEW.entity_id AND id=NEW.regulation_id AND verification_status='VERIFIED' AND classification IN ('REGULATORY','PROFESSIONAL','INTERNAL_POLICY')) THEN RAISE EXCEPTION 'verified applicable obligation required' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'draft required' USING ERRCODE='23514'; END IF;
 ELSE IF OLD.status<>'DRAFT' OR NEW.status<>'APPROVED' THEN RAISE EXCEPTION 'invalid transition' USING ERRCODE='23514'; END IF; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER mandatory_guard BEFORE INSERT OR UPDATE ON irbiam.mandatory_audit FOR EACH ROW EXECUTE FUNCTION irbiam.guard_mandatory();
-- Revalidate at approval time, including obligations registered after draft creation.
CREATE FUNCTION irbiam.guard_mandatory_coverage() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF NEW.status='APPROVED' AND EXISTS(SELECT 1 FROM irbiam.mandatory_audit m WHERE m.entity_id=NEW.entity_id AND m.status='APPROVED' AND extract(year FROM m.due_date)<=NEW.plan_year AND NOT EXISTS(SELECT 1 FROM irbiam.audit_plan_item i WHERE i.entity_id=m.entity_id AND i.plan_id=NEW.id AND i.au_id=m.au_id AND i.mandatory AND i.disposition='Planned')) THEN RAISE EXCEPTION 'mandatory register coverage incomplete' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER mandatory_coverage_guard BEFORE UPDATE ON irbiam.audit_plan FOR EACH ROW EXECUTE FUNCTION irbiam.guard_mandatory_coverage();
COMMIT;
