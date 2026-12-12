BEGIN;
-- Reject inconsistent historical approvals instead of rewriting history.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM irbiam.plan_change c JOIN irbiam.audit_plan p ON p.entity_id=c.entity_id AND p.id=c.new_plan_id WHERE c.status='APPROVED' AND (p.status<>'APPROVED' OR p.checker_id IS DISTINCT FROM c.checker_id)) THEN
 RAISE EXCEPTION 'historical plan change reconciliation required';
 END IF;
END $$;
CREATE FUNCTION irbiam.check_approved_successor() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF NEW.status='APPROVED' AND NOT EXISTS(SELECT 1 FROM irbiam.audit_plan p WHERE p.entity_id=NEW.entity_id AND p.id=NEW.new_plan_id AND p.status='APPROVED' AND p.checker_id=NEW.checker_id) THEN
 RAISE EXCEPTION 'approved plan change requires approved successor in same transaction' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER approved_successor_consistency AFTER INSERT OR UPDATE ON irbiam.plan_change DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION irbiam.check_approved_successor();
CREATE OR REPLACE FUNCTION irbiam.guard_plan_item() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE pstatus text; a irbiam.assessment%ROWTYPE;
BEGIN
 SELECT status INTO pstatus FROM irbiam.audit_plan WHERE entity_id=NEW.entity_id AND id=NEW.plan_id FOR UPDATE;
 IF pstatus IS DISTINCT FROM 'DRAFT' THEN RAISE EXCEPTION 'draft plan required' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM irbiam.plan_change WHERE entity_id=NEW.entity_id AND new_plan_id=NEW.plan_id) THEN RAISE EXCEPTION 'successor items frozen after change submission' USING ERRCODE='23514'; END IF;
 SELECT * INTO a FROM irbiam.assessment WHERE entity_id=NEW.entity_id AND id=NEW.assessment_id AND status='APPROVED';
 IF NOT FOUND OR a.au_id<>NEW.au_id OR (a.inputs->>'mandatory')::boolean IS DISTINCT FROM NEW.mandatory THEN RAISE EXCEPTION 'assessment mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
COMMIT;
