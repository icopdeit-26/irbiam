BEGIN;
ALTER TABLE irbiam.methodology_version ADD COLUMN approved_at timestamptz,
 ADD FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),
 ADD FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 ADD CONSTRAINT methodology_state CHECK((status='DRAFT' AND checker_id IS NULL AND approved_at IS NULL) OR (status IN ('APPROVED','RETIRED') AND checker_id IS NOT NULL AND maker_id<>checker_id AND approved_at IS NOT NULL));
GRANT SELECT,INSERT ON irbiam.methodology_version TO irbiam_app;
GRANT UPDATE(status,checker_id,approved_at) ON irbiam.methodology_version TO irbiam_app;
CREATE FUNCTION irbiam.guard_methodology() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'methodology must begin as draft' USING ERRCODE='23514'; END IF;
 ELSE
  IF OLD.status<>'DRAFT' OR NEW.status<>'APPROVED' OR NEW.parameters<>OLD.parameters OR NEW.version<>OLD.version OR NEW.maker_id<>OLD.maker_id OR NEW.entity_id<>OLD.entity_id THEN RAISE EXCEPTION 'invalid methodology transition' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER methodology_guard BEFORE INSERT OR UPDATE ON irbiam.methodology_version FOR EACH ROW EXECUTE FUNCTION irbiam.guard_methodology();
CREATE TABLE irbiam.assessment(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),au_id uuid NOT NULL,methodology_id uuid NOT NULL,
 inputs jsonb NOT NULL,results jsonb NOT NULL,rationale text NOT NULL,evidence_ref text NOT NULL,
 maker_id uuid NOT NULL,checker_id uuid,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED')),
 created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),
 FOREIGN KEY(entity_id,au_id) REFERENCES irbiam.auditable_unit(entity_id,id),
 FOREIGN KEY(entity_id,methodology_id) REFERENCES irbiam.methodology_version(entity_id,id),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),
 FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='DRAFT' AND checker_id IS NULL AND approved_at IS NULL) OR (status='APPROVED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND approved_at IS NOT NULL)));
CREATE INDEX assessment_au_date ON irbiam.assessment(entity_id,au_id,created_at DESC);
ALTER TABLE irbiam.assessment ENABLE ROW LEVEL SECURITY;
ALTER TABLE irbiam.assessment FORCE ROW LEVEL SECURITY;
CREATE POLICY entity_scope ON irbiam.assessment USING(entity_id=nullif(current_setting('irbiam.entity_id',true),'')::uuid) WITH CHECK(entity_id=nullif(current_setting('irbiam.entity_id',true),'')::uuid);
GRANT SELECT,INSERT ON irbiam.assessment TO irbiam_app;
GRANT UPDATE(status,checker_id,approved_at) ON irbiam.assessment TO irbiam_app;
CREATE FUNCTION irbiam.guard_assessment() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM irbiam.methodology_version WHERE entity_id=NEW.entity_id AND id=NEW.methodology_id AND status='APPROVED') THEN RAISE EXCEPTION 'approved methodology required' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'assessment must begin as draft' USING ERRCODE='23514'; END IF;
 ELSE
  IF OLD.status<>'DRAFT' OR NEW.status<>'APPROVED' OR NEW.inputs<>OLD.inputs OR NEW.results<>OLD.results OR NEW.rationale<>OLD.rationale OR NEW.evidence_ref<>OLD.evidence_ref OR NEW.au_id<>OLD.au_id OR NEW.methodology_id<>OLD.methodology_id OR NEW.maker_id<>OLD.maker_id OR NEW.entity_id<>OLD.entity_id THEN RAISE EXCEPTION 'invalid assessment transition' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assessment_guard BEFORE INSERT OR UPDATE ON irbiam.assessment FOR EACH ROW EXECUTE FUNCTION irbiam.guard_assessment();
COMMIT;
