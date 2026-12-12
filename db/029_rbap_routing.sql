BEGIN;
ALTER TABLE irbiam_identity.account DROP CONSTRAINT account_role_check;
ALTER TABLE irbiam_identity.account ADD CONSTRAINT account_role_check CHECK(role IN ('MASTER_ADMIN','RISK_REPORTER','RISK_VALIDATOR','ACCOUNTING','ACCOUNTING_REVIEWER','AUDITOR','CAE','BOARD_REVIEWER','AUDITEE','VIEWER','COMPLIANCE_REVIEWER','QA_REVIEWER','AUDIT_COMMITTEE'));
ALTER TABLE irbiam.plan_change ADD COLUMN approval_route text NOT NULL DEFAULT 'BOARD_LEGACY' CHECK(approval_route IN ('CAE','COMMITTEE_BOARD','BOARD_LEGACY')),ADD COLUMN committee_id uuid,ADD COLUMN committee_at timestamptz,
 ADD FOREIGN KEY(entity_id,committee_id) REFERENCES irbiam_identity.account(entity_id,id),
 ADD CHECK((committee_id IS NULL)=(committee_at IS NULL)),
 ADD CHECK(committee_id IS NULL OR (committee_id<>maker_id AND committee_id IS DISTINCT FROM checker_id));
GRANT UPDATE(committee_id,committee_at) ON irbiam.plan_change TO irbiam_app;
CREATE FUNCTION irbiam.change_route(e uuid,old_id uuid,new_id uuid) RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
 SELECT CASE WHEN p.planned_hours=0 OR p.available_hours=0 OR abs(n.planned_hours-p.planned_hours)*10>p.planned_hours OR abs(n.available_hours-p.available_hours)*10>p.available_hours OR EXISTS(
 SELECT 1 FROM irbiam.audit_plan_item o JOIN irbiam.assessment a ON a.entity_id=o.entity_id AND a.id=o.assessment_id
 LEFT JOIN irbiam.audit_plan_item x ON x.entity_id=o.entity_id AND x.plan_id=n.id AND x.au_id=o.au_id
 WHERE o.entity_id=e AND o.plan_id=p.id AND o.disposition='Planned' AND (o.mandatory OR lower(a.results->>'category') IN ('high','critical')) AND (x.disposition IS DISTINCT FROM 'Planned' OR x.hours<o.hours)
 ) OR EXISTS(
 SELECT 1 FROM irbiam.audit_plan_item x JOIN irbiam.assessment a ON a.entity_id=x.entity_id AND a.id=x.assessment_id
 WHERE x.entity_id=e AND x.plan_id=n.id AND (x.mandatory OR lower(a.results->>'category') IN ('high','critical')) AND x.disposition<>'Planned'
 ) THEN 'COMMITTEE_BOARD' ELSE 'CAE' END
 FROM irbiam.audit_plan p JOIN irbiam.audit_plan n ON n.entity_id=p.entity_id WHERE p.entity_id=e AND p.id=old_id AND n.id=new_id
$$;
CREATE OR REPLACE FUNCTION irbiam.guard_plan_change() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE p irbiam.audit_plan%ROWTYPE;n irbiam.audit_plan%ROWTYPE; route text; expected_role text;
BEGIN
 SELECT * INTO p FROM irbiam.audit_plan WHERE entity_id=NEW.entity_id AND id=NEW.old_plan_id FOR UPDATE;
 SELECT * INTO n FROM irbiam.audit_plan WHERE entity_id=NEW.entity_id AND id=NEW.new_plan_id FOR UPDATE;
 IF p.status IS DISTINCT FROM 'APPROVED' OR n.status IS DISTINCT FROM 'DRAFT' OR p.plan_year<>n.plan_year OR n.version<=p.version OR EXISTS(SELECT 1 FROM irbiam.plan_change WHERE entity_id=NEW.entity_id AND old_plan_id=NEW.old_plan_id AND status='APPROVED') THEN RAISE EXCEPTION 'invalid plan lineage' USING ERRCODE='23514'; END IF;
 route:=irbiam.change_route(NEW.entity_id,NEW.old_plan_id,NEW.new_plan_id);
 IF TG_OP='INSERT' THEN
 IF NEW.status<>'DRAFT' OR NEW.committee_id IS NOT NULL THEN RAISE EXCEPTION 'draft required' USING ERRCODE='23514'; END IF;
 NEW.approval_route:=route;
 ELSE
 IF OLD.status<>'DRAFT' OR n.approval_blocked OR (to_jsonb(NEW)-ARRAY['status','checker_id','approved_at','committee_id','committee_at','approval_route'])<>(to_jsonb(OLD)-ARRAY['status','checker_id','approved_at','committee_id','committee_at','approval_route']) THEN RAISE EXCEPTION 'invalid change transition' USING ERRCODE='23514'; END IF;
 IF OLD.approval_route='BOARD_LEGACY' THEN NEW.approval_route:=route;
 ELSIF OLD.approval_route IS DISTINCT FROM route OR NEW.approval_route IS DISTINCT FROM OLD.approval_route THEN RAISE EXCEPTION 'approval route changed; review required' USING ERRCODE='23514'; END IF;
 IF NEW.status='DRAFT' THEN
 IF NEW.approval_route<>'COMMITTEE_BOARD' OR OLD.committee_id IS NOT NULL OR NEW.committee_id IS NULL OR NEW.committee_id=n.maker_id OR NOT EXISTS(SELECT 1 FROM irbiam_identity.account WHERE entity_id=NEW.entity_id AND id=NEW.committee_id AND active AND role='AUDIT_COMMITTEE') THEN RAISE EXCEPTION 'independent committee endorsement required' USING ERRCODE='23514'; END IF;
 ELSIF NEW.status='APPROVED' THEN
 expected_role:=CASE WHEN NEW.approval_route='CAE' THEN 'CAE' ELSE 'BOARD_REVIEWER' END;
 IF NEW.committee_id IS DISTINCT FROM OLD.committee_id OR NEW.committee_at IS DISTINCT FROM OLD.committee_at OR NEW.checker_id=n.maker_id OR (NEW.approval_route='COMMITTEE_BOARD' AND NEW.committee_id IS NULL) OR NOT EXISTS(SELECT 1 FROM irbiam_identity.account WHERE entity_id=NEW.entity_id AND id=NEW.checker_id AND active AND role=expected_role) THEN RAISE EXCEPTION 'approval route or independence violation' USING ERRCODE='23514'; END IF;
 ELSE RAISE EXCEPTION 'invalid change transition' USING ERRCODE='23514'; END IF;
 END IF; RETURN NEW;
END $$;
COMMIT;
