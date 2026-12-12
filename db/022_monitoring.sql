BEGIN;
CREATE TABLE irbiam.monitoring_run(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),request_key text NOT NULL,rule_version text NOT NULL CHECK(rule_version='PILOT-MONITOR-1'),
 requested_by uuid NOT NULL,as_of timestamptz NOT NULL DEFAULT now(),exception_count integer NOT NULL CHECK(exception_count>=0),
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,request_key),FOREIGN KEY(entity_id,requested_by) REFERENCES irbiam_identity.account(entity_id,id));
CREATE TABLE irbiam.monitoring_exception(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),run_id uuid NOT NULL,rule_code text NOT NULL CHECK(rule_code IN ('GL_DIFFERENCE','OVERDUE_FINDING','OVERDUE_ESCALATION','OPEN_REASSESSMENT')),
 source_id uuid NOT NULL,detail jsonb NOT NULL,status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','REVIEWED')),
 reviewed_by uuid,reviewed_at timestamptz,review_note text,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,run_id,rule_code,source_id),
 FOREIGN KEY(entity_id,run_id) REFERENCES irbiam.monitoring_run(entity_id,id),FOREIGN KEY(entity_id,reviewed_by) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='OPEN' AND reviewed_by IS NULL AND reviewed_at IS NULL AND review_note IS NULL) OR(status='REVIEWED' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND review_note IS NOT NULL)));
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['monitoring_run','monitoring_exception'] LOOP
 EXECUTE format('ALTER TABLE irbiam.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE irbiam.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY entity_scope ON irbiam.%I USING (entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid) WITH CHECK(entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid)',t);
 EXECUTE format('GRANT SELECT,INSERT ON irbiam.%I TO irbiam_app',t);
END LOOP; END $$;
GRANT UPDATE(status,reviewed_by,reviewed_at,review_note) ON irbiam.monitoring_exception TO irbiam_app;
CREATE FUNCTION irbiam.guard_monitoring_exception() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF TG_OP='INSERT' THEN IF NEW.status<>'OPEN' THEN RAISE EXCEPTION 'open exception required' USING ERRCODE='23514'; END IF;
 ELSE IF OLD.status<>'OPEN' OR NEW.status<>'REVIEWED' OR EXISTS(SELECT 1 FROM irbiam.monitoring_run r WHERE r.entity_id=NEW.entity_id AND r.id=NEW.run_id AND r.requested_by=NEW.reviewed_by) THEN RAISE EXCEPTION 'independent review required' USING ERRCODE='23514'; END IF; END IF; RETURN NEW;
END $$;
CREATE TRIGGER monitoring_review_guard BEFORE INSERT OR UPDATE ON irbiam.monitoring_exception FOR EACH ROW EXECUTE FUNCTION irbiam.guard_monitoring_exception();
COMMIT;
