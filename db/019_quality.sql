BEGIN;
CREATE TABLE irbiam.gias_review(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),standard_ref text NOT NULL,period_year integer NOT NULL CHECK(period_year BETWEEN 2000 AND 2200),
 applicability text NOT NULL CHECK(applicability IN ('APPLICABLE','NOT_APPLICABLE')),conclusion text NOT NULL CHECK(conclusion IN ('CONFORMS','PARTIAL','DOES_NOT_CONFORM','NOT_ASSESSED','NOT_APPLICABLE')),
 rationale text NOT NULL,evidence_ref text NOT NULL,maker_id uuid NOT NULL,checker_id uuid,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED')),created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,standard_ref,period_year),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((applicability='NOT_APPLICABLE')=(conclusion='NOT_APPLICABLE')),
 CHECK((status='DRAFT' AND checker_id IS NULL AND approved_at IS NULL) OR(status='APPROVED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND approved_at IS NOT NULL)));
CREATE TABLE irbiam.quality_action(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),review_id uuid NOT NULL,code text NOT NULL,action_text text NOT NULL,due_date date NOT NULL,
 owner_id uuid NOT NULL,maker_id uuid NOT NULL,completion_ref text,checker_id uuid,status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','SUBMITTED','CLOSED')),created_at timestamptz NOT NULL DEFAULT now(),closed_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,code),
 FOREIGN KEY(entity_id,review_id) REFERENCES irbiam.gias_review(entity_id,id),FOREIGN KEY(entity_id,owner_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='OPEN' AND completion_ref IS NULL AND checker_id IS NULL AND closed_at IS NULL) OR(status='SUBMITTED' AND completion_ref IS NOT NULL AND checker_id IS NULL AND closed_at IS NULL) OR(status='CLOSED' AND completion_ref IS NOT NULL AND checker_id IS NOT NULL AND checker_id<>owner_id AND checker_id<>maker_id AND closed_at IS NOT NULL)));
CREATE TABLE irbiam.implementation_milestone(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),release_ref text NOT NULL,code text NOT NULL,title text NOT NULL,deliverable text NOT NULL,
 target_date date NOT NULL,owner_id uuid NOT NULL,maker_id uuid NOT NULL,completion_ref text,checker_id uuid,status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','SUBMITTED','CLOSED')),created_at timestamptz NOT NULL DEFAULT now(),closed_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,release_ref,code),
 FOREIGN KEY(entity_id,owner_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='OPEN' AND completion_ref IS NULL AND checker_id IS NULL AND closed_at IS NULL) OR(status='SUBMITTED' AND completion_ref IS NOT NULL AND checker_id IS NULL AND closed_at IS NULL) OR(status='CLOSED' AND completion_ref IS NOT NULL AND checker_id IS NOT NULL AND checker_id<>owner_id AND checker_id<>maker_id AND closed_at IS NOT NULL)));
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['gias_review','quality_action','implementation_milestone'] LOOP
 EXECUTE format('ALTER TABLE irbiam.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE irbiam.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY entity_scope ON irbiam.%I USING (entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid) WITH CHECK(entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid)',t);
 EXECUTE format('GRANT SELECT,INSERT ON irbiam.%I TO irbiam_app',t);
END LOOP; END $$;
GRANT UPDATE(status,checker_id,approved_at) ON irbiam.gias_review TO irbiam_app;
GRANT UPDATE(status,completion_ref,checker_id,closed_at) ON irbiam.quality_action,irbiam.implementation_milestone TO irbiam_app;
CREATE FUNCTION irbiam.guard_gias_review() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF TG_OP='INSERT' THEN IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'draft required' USING ERRCODE='23514'; END IF;
 ELSE IF OLD.status<>'DRAFT' OR NEW.status<>'APPROVED' OR NEW.conclusion='NOT_ASSESSED' THEN RAISE EXCEPTION 'completed assessment required' USING ERRCODE='23514'; END IF; END IF; RETURN NEW;
END $$;
CREATE TRIGGER gias_guard BEFORE INSERT OR UPDATE ON irbiam.gias_review FOR EACH ROW EXECUTE FUNCTION irbiam.guard_gias_review();
CREATE FUNCTION irbiam.guard_quality_action() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF TG_OP='INSERT' THEN
 IF NEW.status<>'OPEN' OR NOT EXISTS(SELECT 1 FROM irbiam_identity.account WHERE entity_id=NEW.entity_id AND id=NEW.owner_id AND active AND role IN ('AUDITOR','QA_REVIEWER')) THEN RAISE EXCEPTION 'active owner and open action required' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='quality_action' THEN
 IF NOT EXISTS(SELECT 1 FROM irbiam.gias_review WHERE entity_id=NEW.entity_id AND id=NEW.review_id AND status='APPROVED' AND conclusion IN ('PARTIAL','DOES_NOT_CONFORM')) THEN RAISE EXCEPTION 'approved gap required' USING ERRCODE='23514'; END IF;
 END IF;
 ELSE
 IF NOT ((OLD.status='OPEN' AND NEW.status='SUBMITTED') OR(OLD.status='SUBMITTED' AND NEW.status='CLOSED' AND NEW.completion_ref=OLD.completion_ref)) THEN RAISE EXCEPTION 'invalid action transition' USING ERRCODE='23514'; END IF;
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER quality_action_guard BEFORE INSERT OR UPDATE ON irbiam.quality_action FOR EACH ROW EXECUTE FUNCTION irbiam.guard_quality_action();
CREATE TRIGGER milestone_guard BEFORE INSERT OR UPDATE ON irbiam.implementation_milestone FOR EACH ROW EXECUTE FUNCTION irbiam.guard_quality_action();
COMMIT;
