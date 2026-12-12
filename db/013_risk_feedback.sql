BEGIN;
CREATE TABLE irbiam.incident_impact(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),event_id uuid NOT NULL,failed_control_id uuid,
 customers integer NOT NULL CHECK(customers>=0),disruption_minutes integer NOT NULL CHECK(disruption_minutes>=0),
 nonfinancial integer NOT NULL CHECK(nonfinancial BETWEEN 1 AND 4),root_cause text NOT NULL,evidence_ref text NOT NULL,
 maker_id uuid NOT NULL,checker_id uuid,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','VALIDATED')),
 severity integer CHECK(severity BETWEEN 1 AND 4),policy_snapshot jsonb,loss_snapshot jsonb,validated_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(entity_id,id),UNIQUE(entity_id,event_id),
 FOREIGN KEY(entity_id,event_id) REFERENCES irbiam.risk_event(entity_id,id),
 FOREIGN KEY(entity_id,failed_control_id) REFERENCES irbiam.control(entity_id,id),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),
 FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='DRAFT' AND checker_id IS NULL AND severity IS NULL AND policy_snapshot IS NULL AND loss_snapshot IS NULL AND validated_at IS NULL) OR(status='VALIDATED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND severity IS NOT NULL AND policy_snapshot IS NOT NULL AND loss_snapshot IS NOT NULL AND validated_at IS NOT NULL)));
CREATE TABLE irbiam.reassessment_signal(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),au_id uuid NOT NULL,
 signal_key text NOT NULL,signal_type text NOT NULL CHECK(signal_type IN ('RISK_RECURRENCE','CONTROL_FAILURE','MATERIAL_EVENT','APPETITE_BREACH')),
 source_id uuid NOT NULL,detail jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','ACKNOWLEDGED')),acknowledged_by uuid,acknowledged_at timestamptz,review_note text,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,signal_key),
 FOREIGN KEY(entity_id,au_id) REFERENCES irbiam.auditable_unit(entity_id,id),
 FOREIGN KEY(entity_id,acknowledged_by) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='OPEN' AND acknowledged_by IS NULL AND acknowledged_at IS NULL AND review_note IS NULL) OR(status='ACKNOWLEDGED' AND acknowledged_by IS NOT NULL AND acknowledged_at IS NOT NULL AND review_note IS NOT NULL)));
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['incident_impact','reassessment_signal'] LOOP
 EXECUTE format('ALTER TABLE irbiam.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE irbiam.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY entity_scope ON irbiam.%I USING (entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid) WITH CHECK(entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid)',t);
END LOOP; END $$;
GRANT SELECT,INSERT ON irbiam.incident_impact,irbiam.reassessment_signal TO irbiam_app;
GRANT UPDATE(status,checker_id,severity,policy_snapshot,loss_snapshot,validated_at) ON irbiam.incident_impact TO irbiam_app;
GRANT UPDATE(status,acknowledged_by,acknowledged_at,review_note) ON irbiam.reassessment_signal TO irbiam_app;
CREATE FUNCTION irbiam.guard_impact() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM irbiam.risk_event e WHERE e.entity_id=NEW.entity_id AND e.id=NEW.event_id AND e.status='VALIDATED' AND (NEW.failed_control_id IS NULL OR EXISTS(SELECT 1 FROM irbiam.control c WHERE c.entity_id=e.entity_id AND c.id=NEW.failed_control_id AND c.risk_id=e.risk_id))) THEN RAISE EXCEPTION 'validated event and matching control required' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'draft required' USING ERRCODE='23514'; END IF;
 ELSE IF OLD.status<>'DRAFT' OR NEW.status<>'VALIDATED' THEN RAISE EXCEPTION 'invalid impact transition' USING ERRCODE='23514'; END IF; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER impact_guard BEFORE INSERT OR UPDATE ON irbiam.incident_impact FOR EACH ROW EXECUTE FUNCTION irbiam.guard_impact();
CREATE FUNCTION irbiam.guard_signal() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF TG_OP='INSERT' THEN IF NEW.status<>'OPEN' THEN RAISE EXCEPTION 'open signal required' USING ERRCODE='23514'; END IF;
 ELSE IF OLD.status<>'OPEN' OR NEW.status<>'ACKNOWLEDGED' THEN RAISE EXCEPTION 'invalid signal transition' USING ERRCODE='23514'; END IF; END IF; RETURN NEW;
END $$;
CREATE TRIGGER signal_guard BEFORE INSERT OR UPDATE ON irbiam.reassessment_signal FOR EACH ROW EXECUTE FUNCTION irbiam.guard_signal();
CREATE INDEX event_recurrence ON irbiam.risk_event(entity_id,risk_id,occurred_at) WHERE status='VALIDATED';
CREATE INDEX impact_control ON irbiam.incident_impact(entity_id,failed_control_id) WHERE status='VALIDATED';
CREATE FUNCTION irbiam.signal_event() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE au uuid;n integer;
BEGIN
 IF NEW.status='VALIDATED' AND OLD.status<>'VALIDATED' THEN
  SELECT au_id INTO STRICT au FROM irbiam.risk WHERE entity_id=NEW.entity_id AND id=NEW.risk_id;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.entity_id::text||NEW.risk_id::text,13));
  SELECT count(*) INTO n FROM irbiam.risk_event WHERE entity_id=NEW.entity_id AND risk_id=NEW.risk_id AND status='VALIDATED' AND occurred_at>now()-interval '12 months' AND occurred_at<=now();
  IF n>=3 AND NEW.occurred_at>now()-interval '12 months' AND NEW.occurred_at<=now() THEN
   INSERT INTO irbiam.reassessment_signal(entity_id,au_id,signal_key,signal_type,source_id,detail) VALUES(NEW.entity_id,au,'recurrence:'||NEW.id,'RISK_RECURRENCE',NEW.id,jsonb_build_object('risk_id',NEW.risk_id,'count_12m',n)) ON CONFLICT(entity_id,signal_key) DO NOTHING;
  END IF;
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER event_reassessment AFTER UPDATE ON irbiam.risk_event FOR EACH ROW EXECUTE FUNCTION irbiam.signal_event();
CREATE FUNCTION irbiam.signal_observation() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE au uuid;
BEGIN
 IF NEW.kind='APPETITE' AND NEW.rating='RED' AND NEW.status='VALIDATED' AND OLD.status<>'VALIDATED' THEN
 SELECT au_id INTO STRICT au FROM irbiam.risk WHERE entity_id=NEW.entity_id AND id=NEW.risk_id;
 INSERT INTO irbiam.reassessment_signal(entity_id,au_id,signal_key,signal_type,source_id,detail) VALUES(NEW.entity_id,au,'appetite:'||NEW.id,'APPETITE_BREACH',NEW.id,jsonb_build_object('risk_id',NEW.risk_id,'metric',NEW.metric_code,'period',NEW.period_date)) ON CONFLICT(entity_id,signal_key) DO NOTHING;
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER appetite_reassessment AFTER UPDATE ON irbiam.risk_observation FOR EACH ROW EXECUTE FUNCTION irbiam.signal_observation();
CREATE FUNCTION irbiam.signal_impact() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE au uuid;n integer;event_date timestamptz;
BEGIN
 IF NEW.status='VALIDATED' AND OLD.status<>'VALIDATED' THEN
 SELECT r.au_id,e.occurred_at INTO STRICT au,event_date FROM irbiam.risk_event e JOIN irbiam.risk r ON r.entity_id=e.entity_id AND r.id=e.risk_id WHERE e.entity_id=NEW.entity_id AND e.id=NEW.event_id;
 IF NEW.severity=4 AND event_date>now()-interval '12 months' AND event_date<=now() THEN
 INSERT INTO irbiam.reassessment_signal(entity_id,au_id,signal_key,signal_type,source_id,detail) VALUES(NEW.entity_id,au,'material:'||NEW.id,'MATERIAL_EVENT',NEW.id,jsonb_build_object('event_id',NEW.event_id,'severity',NEW.severity)) ON CONFLICT(entity_id,signal_key) DO NOTHING;
 END IF;
 IF NEW.failed_control_id IS NOT NULL THEN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.entity_id::text||NEW.failed_control_id::text,14));
 SELECT count(*) INTO n FROM irbiam.incident_impact i JOIN irbiam.risk_event e ON e.entity_id=i.entity_id AND e.id=i.event_id WHERE i.entity_id=NEW.entity_id AND i.failed_control_id=NEW.failed_control_id AND i.status='VALIDATED' AND e.occurred_at>now()-interval '12 months' AND e.occurred_at<=now();
 IF n>=2 AND event_date>now()-interval '12 months' AND event_date<=now() THEN
 INSERT INTO irbiam.reassessment_signal(entity_id,au_id,signal_key,signal_type,source_id,detail) VALUES(NEW.entity_id,au,'control:'||NEW.id,'CONTROL_FAILURE',NEW.id,jsonb_build_object('control_id',NEW.failed_control_id,'count_12m',n)) ON CONFLICT(entity_id,signal_key) DO NOTHING;
 END IF; END IF; END IF; RETURN NEW;
END $$;
CREATE TRIGGER impact_reassessment AFTER UPDATE ON irbiam.incident_impact FOR EACH ROW EXECUTE FUNCTION irbiam.signal_impact();
COMMIT;
