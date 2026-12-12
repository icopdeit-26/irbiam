BEGIN;
CREATE TABLE irbiam.plan_change(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),old_plan_id uuid NOT NULL,new_plan_id uuid NOT NULL,
 trigger_type text NOT NULL CHECK(trigger_type IN ('MATERIAL_EVENT','FRAUD','CYBER','APPETITE','RISK_PROFILE','REGULATORY','NEW_PRODUCT','STRATEGY','CONTROL_FAILURE','BOARD_CONCERN','RESOURCE_SHORTFALL')),
 rationale text NOT NULL,evidence_ref text NOT NULL,impact jsonb NOT NULL,
 maker_id uuid NOT NULL,checker_id uuid,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED')),
 created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,new_plan_id),CHECK(old_plan_id<>new_plan_id),
 FOREIGN KEY(entity_id,old_plan_id) REFERENCES irbiam.audit_plan(entity_id,id),
 FOREIGN KEY(entity_id,new_plan_id) REFERENCES irbiam.audit_plan(entity_id,id),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),
 FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='DRAFT' AND checker_id IS NULL AND approved_at IS NULL) OR (status='APPROVED' AND checker_id IS NOT NULL AND maker_id<>checker_id AND approved_at IS NOT NULL)));
ALTER TABLE irbiam.plan_change ENABLE ROW LEVEL SECURITY;
ALTER TABLE irbiam.plan_change FORCE ROW LEVEL SECURITY;
CREATE POLICY entity_scope ON irbiam.plan_change USING(entity_id=nullif(current_setting('irbiam.entity_id',true),'')::uuid) WITH CHECK(entity_id=nullif(current_setting('irbiam.entity_id',true),'')::uuid);
GRANT SELECT,INSERT ON irbiam.plan_change TO irbiam_app;
GRANT UPDATE(status,checker_id,approved_at) ON irbiam.plan_change TO irbiam_app;
CREATE UNIQUE INDEX approved_successor ON irbiam.plan_change(entity_id,old_plan_id) WHERE status='APPROVED';
CREATE FUNCTION irbiam.guard_plan_change() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE p irbiam.audit_plan%ROWTYPE;n irbiam.audit_plan%ROWTYPE;
BEGIN
 SELECT * INTO p FROM irbiam.audit_plan WHERE entity_id=NEW.entity_id AND id=NEW.old_plan_id FOR UPDATE;
 SELECT * INTO n FROM irbiam.audit_plan WHERE entity_id=NEW.entity_id AND id=NEW.new_plan_id FOR UPDATE;
 IF p.status IS DISTINCT FROM 'APPROVED' OR n.status IS DISTINCT FROM 'DRAFT' OR p.plan_year<>n.plan_year OR n.version<=p.version OR EXISTS(SELECT 1 FROM irbiam.plan_change WHERE entity_id=NEW.entity_id AND old_plan_id=NEW.old_plan_id AND status='APPROVED') THEN RAISE EXCEPTION 'invalid plan lineage' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'draft required' USING ERRCODE='23514'; END IF;
 ELSE
  IF OLD.status<>'DRAFT' OR NEW.status<>'APPROVED' OR n.approval_blocked OR (to_jsonb(NEW)-ARRAY['status','checker_id','approved_at'])<>(to_jsonb(OLD)-ARRAY['status','checker_id','approved_at']) THEN RAISE EXCEPTION 'invalid change approval' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER plan_change_guard BEFORE INSERT OR UPDATE ON irbiam.plan_change FOR EACH ROW EXECUTE FUNCTION irbiam.guard_plan_change();
-- Require approved change evidence for any successor of an already approved plan.
CREATE FUNCTION irbiam.guard_plan_lineage() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF NEW.status='APPROVED' THEN
  -- Serialize approvals within an entity/year even when no plan exists yet.
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.entity_id::text||':'||NEW.plan_year::text,0));
  IF EXISTS(SELECT 1 FROM irbiam.audit_plan WHERE entity_id=NEW.entity_id AND plan_year=NEW.plan_year AND status='APPROVED' AND id<>NEW.id) AND NOT EXISTS(SELECT 1 FROM irbiam.plan_change WHERE entity_id=NEW.entity_id AND new_plan_id=NEW.id AND status='APPROVED' AND checker_id=NEW.checker_id) THEN RAISE EXCEPTION 'approved change required' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER plan_lineage_guard BEFORE UPDATE ON irbiam.audit_plan FOR EACH ROW EXECUTE FUNCTION irbiam.guard_plan_lineage();
COMMIT;
