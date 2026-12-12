BEGIN;
ALTER TABLE irbiam.engagement ADD COLUMN competency_snapshot jsonb;
CREATE FUNCTION irbiam.guard_engagement_competency() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE requirements jsonb; gaps integer; total integer;
BEGIN
 SELECT coalesce(jsonb_agg(jsonb_build_object('requirement_id',r.id,'skill_code',r.skill_code,'required',r.min_proficiency,'competency_id',s.id,'available',s.proficiency,'valid_until',s.valid_until) ORDER BY r.skill_code),'[]'::jsonb),
 count(*) FILTER(WHERE s.id IS NULL OR s.proficiency<r.min_proficiency),count(*)
 INTO requirements,gaps,total
 FROM irbiam.au_skill_requirement r
 LEFT JOIN LATERAL (SELECT c.id,c.proficiency,c.valid_until FROM irbiam.auditor_competency c
 WHERE c.entity_id=r.entity_id AND c.auditor_id=NEW.lead_id AND c.skill_code=r.skill_code AND c.status='APPROVED' AND c.assessed_on<=(now() AT TIME ZONE 'Asia/Jakarta')::date
 ORDER BY c.assessed_on DESC,c.id DESC LIMIT 1) s ON s.valid_until>=(now() AT TIME ZONE 'Asia/Jakarta')::date
 WHERE r.entity_id=NEW.entity_id AND r.au_id=NEW.au_id AND r.status='APPROVED';
 IF gaps>0 THEN RAISE EXCEPTION 'auditor competency gap' USING ERRCODE='23514'; END IF;
 NEW.competency_snapshot=jsonb_build_object('status',CASE WHEN total=0 THEN 'UNASSESSED' ELSE 'MATCH' END,'assessed_at',now(),'requirements',requirements,'policy','PILOT-COMPETENCY-1');
 RETURN NEW;
END $$;
CREATE TRIGGER engagement_competency_guard BEFORE INSERT ON irbiam.engagement FOR EACH ROW EXECUTE FUNCTION irbiam.guard_engagement_competency();
CREATE FUNCTION irbiam.guard_engagement_pending() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF OLD.status='OPEN' AND NEW.status='REPORTED' AND EXISTS(SELECT 1 FROM irbiam.assistance_draft WHERE entity_id=NEW.entity_id AND engagement_id=NEW.id AND status='DRAFT') THEN RAISE EXCEPTION 'pending assistance review' USING ERRCODE='23514'; END IF;
 IF NEW.status IN ('REPORTED','CLOSED') AND EXISTS(SELECT 1 FROM irbiam.audit_timesheet WHERE entity_id=NEW.entity_id AND engagement_id=NEW.id AND status<>'APPROVED') THEN RAISE EXCEPTION 'pending timesheet review' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER engagement_pending_guard BEFORE UPDATE ON irbiam.engagement FOR EACH ROW EXECUTE FUNCTION irbiam.guard_engagement_pending();
COMMIT;
