BEGIN;
CREATE TABLE irbiam.audit_sample(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),engagement_id uuid NOT NULL,code text NOT NULL,
 method text NOT NULL CHECK(method IN ('RANDOM','SYSTEMATIC')),population jsonb NOT NULL CHECK(jsonb_typeof(population)='array'),
 population_hash text NOT NULL CHECK(population_hash~'^[a-f0-9]{64}$'),sample_size integer NOT NULL CHECK(sample_size>0),
 selected jsonb NOT NULL CHECK(jsonb_typeof(selected)='array'),seed text NOT NULL CHECK(seed~'^[a-f0-9]{64}$'),
 algorithm text NOT NULL CHECK(algorithm='PILOT-SAMPLE-1'),rationale text NOT NULL,evidence_ref text NOT NULL,
 maker_id uuid NOT NULL,checker_id uuid,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED')),
 created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,engagement_id,code),CHECK(sample_size<=jsonb_array_length(population) AND sample_size=jsonb_array_length(selected)),
 FOREIGN KEY(entity_id,engagement_id) REFERENCES irbiam.engagement(entity_id,id),FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='DRAFT' AND checker_id IS NULL AND approved_at IS NULL) OR(status='APPROVED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND approved_at IS NOT NULL)));
ALTER TABLE irbiam.audit_sample ENABLE ROW LEVEL SECURITY;
ALTER TABLE irbiam.audit_sample FORCE ROW LEVEL SECURITY;
CREATE POLICY entity_scope ON irbiam.audit_sample USING(entity_id=nullif(current_setting('irbiam.entity_id',true),'')::uuid) WITH CHECK(entity_id=nullif(current_setting('irbiam.entity_id',true),'')::uuid);
GRANT SELECT,INSERT ON irbiam.audit_sample TO irbiam_app;
GRANT UPDATE(status,checker_id,approved_at) ON irbiam.audit_sample TO irbiam_app;
CREATE FUNCTION irbiam.guard_sample() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE e irbiam.engagement%ROWTYPE;
BEGIN
 SELECT * INTO e FROM irbiam.engagement WHERE entity_id=NEW.entity_id AND id=NEW.engagement_id FOR UPDATE;
 IF e.status IS DISTINCT FROM 'OPEN' OR e.lead_id<>NEW.maker_id THEN RAISE EXCEPTION 'assigned open engagement required' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'draft required' USING ERRCODE='23514'; END IF;
 ELSE IF OLD.status<>'DRAFT' OR NEW.status<>'APPROVED' THEN RAISE EXCEPTION 'invalid sample transition' USING ERRCODE='23514'; END IF; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER sample_guard BEFORE INSERT OR UPDATE ON irbiam.audit_sample FOR EACH ROW EXECUTE FUNCTION irbiam.guard_sample();
CREATE FUNCTION irbiam.guard_pending_samples() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF OLD.status='OPEN' AND NEW.status='REPORTED' AND EXISTS(SELECT 1 FROM irbiam.audit_sample WHERE entity_id=NEW.entity_id AND engagement_id=NEW.id AND status<>'APPROVED') THEN RAISE EXCEPTION 'pending sample review' USING ERRCODE='23514'; END IF;RETURN NEW;
END $$;
CREATE TRIGGER sample_reporting_guard BEFORE UPDATE ON irbiam.engagement FOR EACH ROW EXECUTE FUNCTION irbiam.guard_pending_samples();
COMMIT;
