BEGIN;
CREATE TABLE irbiam.special_case(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),code text NOT NULL,au_id uuid NOT NULL,
 title text NOT NULL,scope text NOT NULL,authorization_ref text NOT NULL,lead_id uuid NOT NULL,maker_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','AUTHORIZED','SUBMITTED','CLOSED')),
 authorizer_id uuid,authorized_at timestamptz,conclusion_ref text,submitted_at timestamptz,closer_id uuid,closed_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,code),CHECK(lead_id<>maker_id),
 FOREIGN KEY(entity_id,au_id) REFERENCES irbiam.auditable_unit(entity_id,id),
 FOREIGN KEY(entity_id,lead_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,authorizer_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,closer_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK(authorizer_id IS NULL OR(authorizer_id<>maker_id AND authorizer_id<>lead_id)),CHECK(closer_id IS NULL OR(closer_id<>maker_id AND closer_id<>lead_id)),
 CHECK((status='DRAFT' AND authorizer_id IS NULL AND authorized_at IS NULL AND conclusion_ref IS NULL AND submitted_at IS NULL AND closer_id IS NULL AND closed_at IS NULL) OR
 (status='AUTHORIZED' AND authorizer_id IS NOT NULL AND authorized_at IS NOT NULL AND conclusion_ref IS NULL AND submitted_at IS NULL AND closer_id IS NULL AND closed_at IS NULL) OR
 (status='SUBMITTED' AND authorizer_id IS NOT NULL AND authorized_at IS NOT NULL AND conclusion_ref IS NOT NULL AND submitted_at IS NOT NULL AND closer_id IS NULL AND closed_at IS NULL) OR
 (status='CLOSED' AND authorizer_id IS NOT NULL AND authorized_at IS NOT NULL AND conclusion_ref IS NOT NULL AND submitted_at IS NOT NULL AND closer_id IS NOT NULL AND closed_at IS NOT NULL)));
CREATE TABLE irbiam.special_evidence(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),case_id uuid NOT NULL,code text NOT NULL,evidence_ref text NOT NULL,
 sha256 text NOT NULL CHECK(sha256~'^[a-f0-9]{64}$'),custody_note text NOT NULL,collector_id uuid NOT NULL,collected_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,case_id,code),FOREIGN KEY(entity_id,case_id) REFERENCES irbiam.special_case(entity_id,id),FOREIGN KEY(entity_id,collector_id) REFERENCES irbiam_identity.account(entity_id,id));
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['special_case','special_evidence'] LOOP
 EXECUTE format('ALTER TABLE irbiam.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE irbiam.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY entity_scope ON irbiam.%I USING (entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid) WITH CHECK(entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid)',t);
 EXECUTE format('GRANT SELECT,INSERT ON irbiam.%I TO irbiam_app',t);
END LOOP; END $$;
GRANT UPDATE(status,authorizer_id,authorized_at,conclusion_ref,submitted_at,closer_id,closed_at) ON irbiam.special_case TO irbiam_app;
CREATE FUNCTION irbiam.guard_special_case() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF TG_OP='INSERT' THEN
 IF NEW.status<>'DRAFT' OR NOT EXISTS(SELECT 1 FROM irbiam_identity.account WHERE entity_id=NEW.entity_id AND id=NEW.lead_id AND active AND role='AUDITOR') THEN RAISE EXCEPTION 'draft and active investigator required' USING ERRCODE='23514'; END IF;
 ELSE
 IF NOT ((OLD.status='DRAFT' AND NEW.status='AUTHORIZED') OR(OLD.status='AUTHORIZED' AND NEW.status='SUBMITTED') OR(OLD.status='SUBMITTED' AND NEW.status='CLOSED')) THEN RAISE EXCEPTION 'invalid case transition' USING ERRCODE='23514'; END IF;
 IF OLD.authorizer_id IS NOT NULL AND (NEW.authorizer_id IS DISTINCT FROM OLD.authorizer_id OR NEW.authorized_at IS DISTINCT FROM OLD.authorized_at) THEN RAISE EXCEPTION 'authorization immutable' USING ERRCODE='23514'; END IF;
 IF OLD.conclusion_ref IS NOT NULL AND (NEW.conclusion_ref IS DISTINCT FROM OLD.conclusion_ref OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at) THEN RAISE EXCEPTION 'conclusion immutable' USING ERRCODE='23514'; END IF;
 IF NEW.status='SUBMITTED' AND NOT EXISTS(SELECT 1 FROM irbiam.special_evidence WHERE entity_id=NEW.entity_id AND case_id=NEW.id) THEN RAISE EXCEPTION 'evidence register required' USING ERRCODE='23514'; END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER special_case_guard BEFORE INSERT OR UPDATE ON irbiam.special_case FOR EACH ROW EXECUTE FUNCTION irbiam.guard_special_case();
CREATE FUNCTION irbiam.guard_special_evidence() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE s irbiam.special_case%ROWTYPE;
BEGIN
 SELECT * INTO s FROM irbiam.special_case WHERE entity_id=NEW.entity_id AND id=NEW.case_id FOR UPDATE;
 IF s.status IS DISTINCT FROM 'AUTHORIZED' OR s.lead_id IS DISTINCT FROM NEW.collector_id THEN RAISE EXCEPTION 'authorized assigned investigator required' USING ERRCODE='23514'; END IF;RETURN NEW;
END $$;
CREATE TRIGGER special_evidence_guard BEFORE INSERT ON irbiam.special_evidence FOR EACH ROW EXECUTE FUNCTION irbiam.guard_special_evidence();
COMMIT;
