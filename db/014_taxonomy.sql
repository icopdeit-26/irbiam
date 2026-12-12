BEGIN;
CREATE TABLE irbiam.risk_taxonomy(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),parent_id uuid,code text NOT NULL,name text NOT NULL,
 maker_id uuid NOT NULL,checker_id uuid,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED')),created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,code),FOREIGN KEY(entity_id,parent_id) REFERENCES irbiam.risk_taxonomy(entity_id,id),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK(parent_id IS NULL OR parent_id<>id),CHECK((status='DRAFT' AND checker_id IS NULL AND approved_at IS NULL) OR(status='APPROVED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND approved_at IS NOT NULL)));
CREATE TABLE irbiam.risk_taxonomy_assignment(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),risk_id uuid NOT NULL,taxonomy_id uuid NOT NULL,evidence_ref text NOT NULL,
 maker_id uuid NOT NULL,checker_id uuid,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED')),created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,risk_id,taxonomy_id),
 FOREIGN KEY(entity_id,risk_id) REFERENCES irbiam.risk(entity_id,id),FOREIGN KEY(entity_id,taxonomy_id) REFERENCES irbiam.risk_taxonomy(entity_id,id),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='DRAFT' AND checker_id IS NULL AND approved_at IS NULL) OR(status='APPROVED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND approved_at IS NOT NULL)));
CREATE UNIQUE INDEX one_primary_risk_taxonomy ON irbiam.risk_taxonomy_assignment(entity_id,risk_id) WHERE status='APPROVED';
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['risk_taxonomy','risk_taxonomy_assignment'] LOOP
 EXECUTE format('ALTER TABLE irbiam.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE irbiam.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY entity_scope ON irbiam.%I USING (entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid) WITH CHECK(entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid)',t);
END LOOP; END $$;
GRANT SELECT,INSERT ON irbiam.risk_taxonomy,irbiam.risk_taxonomy_assignment TO irbiam_app;
GRANT UPDATE(status,checker_id,approved_at) ON irbiam.risk_taxonomy,irbiam.risk_taxonomy_assignment TO irbiam_app;
CREATE FUNCTION irbiam.guard_taxonomy() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF TG_OP='INSERT' THEN IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'draft required' USING ERRCODE='23514'; END IF;
 ELSE IF OLD.status<>'DRAFT' OR NEW.status<>'APPROVED' THEN RAISE EXCEPTION 'invalid transition' USING ERRCODE='23514'; END IF; END IF;
 IF TG_TABLE_NAME='risk_taxonomy' THEN
  IF NEW.parent_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM irbiam.risk_taxonomy WHERE entity_id=NEW.entity_id AND id=NEW.parent_id AND status='APPROVED') THEN RAISE EXCEPTION 'approved parent required' USING ERRCODE='23514'; END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM irbiam.risk_taxonomy WHERE entity_id=NEW.entity_id AND id=NEW.taxonomy_id AND status='APPROVED') THEN RAISE EXCEPTION 'approved taxonomy required' USING ERRCODE='23514'; END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER taxonomy_guard BEFORE INSERT OR UPDATE ON irbiam.risk_taxonomy FOR EACH ROW EXECUTE FUNCTION irbiam.guard_taxonomy();
CREATE TRIGGER taxonomy_assignment_guard BEFORE INSERT OR UPDATE ON irbiam.risk_taxonomy_assignment FOR EACH ROW EXECUTE FUNCTION irbiam.guard_taxonomy();
COMMIT;
