BEGIN;
CREATE TABLE irbiam.audit_timesheet(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),engagement_id uuid NOT NULL,
 auditor_id uuid NOT NULL,work_date date NOT NULL,minutes integer NOT NULL CHECK(minutes BETWEEN 1 AND 1440),
 activity text NOT NULL CHECK(activity IN ('PLANNING','FIELDWORK','REPORTING','FOLLOW_UP','QUALITY_REVIEW')),
 description text NOT NULL,evidence_ref text NOT NULL,checker_id uuid,
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','SUBMITTED','APPROVED')),
 created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,auditor_id,engagement_id,work_date,activity),
 FOREIGN KEY(entity_id,engagement_id) REFERENCES irbiam.engagement(entity_id,id),
 FOREIGN KEY(entity_id,auditor_id) REFERENCES irbiam_identity.account(entity_id,id),
 FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status IN ('DRAFT','SUBMITTED') AND checker_id IS NULL AND approved_at IS NULL) OR(status='APPROVED' AND checker_id IS NOT NULL AND checker_id<>auditor_id AND approved_at IS NOT NULL)));
ALTER TABLE irbiam.audit_timesheet ENABLE ROW LEVEL SECURITY;
ALTER TABLE irbiam.audit_timesheet FORCE ROW LEVEL SECURITY;
CREATE POLICY entity_scope ON irbiam.audit_timesheet USING(entity_id=nullif(current_setting('irbiam.entity_id',true),'')::uuid) WITH CHECK(entity_id=nullif(current_setting('irbiam.entity_id',true),'')::uuid);
GRANT SELECT,INSERT ON irbiam.audit_timesheet TO irbiam_app;
GRANT UPDATE(status,checker_id,approved_at) ON irbiam.audit_timesheet TO irbiam_app;
CREATE INDEX timesheet_day ON irbiam.audit_timesheet(entity_id,auditor_id,work_date);
CREATE FUNCTION irbiam.guard_timesheet() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE e irbiam.engagement%ROWTYPE; used integer;
BEGIN
 SELECT * INTO e FROM irbiam.engagement WHERE entity_id=NEW.entity_id AND id=NEW.engagement_id FOR UPDATE;
 IF e.lead_id IS DISTINCT FROM NEW.auditor_id THEN RAISE EXCEPTION 'assigned auditor required' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
 IF NEW.status<>'DRAFT' OR e.status='CLOSED' OR NEW.work_date>(now() AT TIME ZONE 'Asia/Jakarta')::date THEN RAISE EXCEPTION 'open engagement and nonfuture work date required' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.entity_id::text||':'||NEW.auditor_id::text||':'||NEW.work_date::text,20));
 SELECT coalesce(sum(minutes),0) INTO used FROM irbiam.audit_timesheet WHERE entity_id=NEW.entity_id AND auditor_id=NEW.auditor_id AND work_date=NEW.work_date;
 IF used+NEW.minutes>1440 THEN RAISE EXCEPTION 'daily time exceeds 24 hours' USING ERRCODE='23514'; END IF;
 ELSE
 IF NOT ((OLD.status='DRAFT' AND NEW.status='SUBMITTED') OR(OLD.status='SUBMITTED' AND NEW.status='APPROVED')) THEN RAISE EXCEPTION 'invalid timesheet transition' USING ERRCODE='23514'; END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER timesheet_guard BEFORE INSERT OR UPDATE ON irbiam.audit_timesheet FOR EACH ROW EXECUTE FUNCTION irbiam.guard_timesheet();
COMMIT;
