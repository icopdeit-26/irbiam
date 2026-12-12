BEGIN;
CREATE TABLE irbiam.strategic_risk_link(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),objective_id uuid NOT NULL,risk_id uuid NOT NULL,
 significance integer NOT NULL CHECK(significance BETWEEN 1 AND 5),rationale text NOT NULL,evidence_ref text NOT NULL,
 maker_id uuid NOT NULL,checker_id uuid,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED')),created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,objective_id,risk_id),
 FOREIGN KEY(entity_id,objective_id) REFERENCES irbiam.strategic_objective(entity_id,id),FOREIGN KEY(entity_id,risk_id) REFERENCES irbiam.risk(entity_id,id),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='DRAFT' AND checker_id IS NULL AND approved_at IS NULL) OR(status='APPROVED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND approved_at IS NOT NULL)));
CREATE TABLE irbiam.auditor_competency(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),auditor_id uuid NOT NULL,skill_code text NOT NULL,
 proficiency integer NOT NULL CHECK(proficiency BETWEEN 1 AND 5),assessed_on date NOT NULL,valid_until date NOT NULL CHECK(valid_until>=assessed_on),
 evidence_ref text NOT NULL,maker_id uuid NOT NULL,checker_id uuid,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED')),created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,auditor_id,skill_code,assessed_on),
 FOREIGN KEY(entity_id,auditor_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='DRAFT' AND checker_id IS NULL AND approved_at IS NULL) OR(status='APPROVED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND checker_id<>auditor_id AND approved_at IS NOT NULL)));
CREATE TABLE irbiam.au_skill_requirement(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),au_id uuid NOT NULL,skill_code text NOT NULL,min_proficiency integer NOT NULL CHECK(min_proficiency BETWEEN 1 AND 5),
 evidence_ref text NOT NULL,maker_id uuid NOT NULL,checker_id uuid,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED')),created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,au_id,skill_code),
 FOREIGN KEY(entity_id,au_id) REFERENCES irbiam.auditable_unit(entity_id,id),FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='DRAFT' AND checker_id IS NULL AND approved_at IS NULL) OR(status='APPROVED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND approved_at IS NOT NULL)));
CREATE TABLE irbiam.resource_budget(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),plan_id uuid NOT NULL,
 internal_hours numeric(12,2) NOT NULL CHECK(internal_hours>=0),external_hours numeric(12,2) NOT NULL CHECK(external_hours>=0),
 internal_rate_idr numeric(18,0) NOT NULL CHECK(internal_rate_idr>=0),external_rate_idr numeric(18,0) NOT NULL CHECK(external_rate_idr>=0),travel_idr numeric(24,0) NOT NULL CHECK(travel_idr>=0),other_idr numeric(24,0) NOT NULL CHECK(other_idr>=0),budget_limit_idr numeric(24,0) NOT NULL CHECK(budget_limit_idr>=0),
 estimated_idr numeric GENERATED ALWAYS AS (ceil(internal_hours*internal_rate_idr+external_hours*external_rate_idr+travel_idr+other_idr)) STORED,
 budget_gap_idr numeric GENERATED ALWAYS AS (greatest(0,ceil(internal_hours*internal_rate_idr+external_hours*external_rate_idr+travel_idr+other_idr)-budget_limit_idr)) STORED,
 evidence_ref text NOT NULL,maker_id uuid NOT NULL,checker_id uuid,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED')),created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,plan_id),FOREIGN KEY(entity_id,plan_id) REFERENCES irbiam.audit_plan(entity_id,id),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='DRAFT' AND checker_id IS NULL AND approved_at IS NULL) OR(status='APPROVED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND approved_at IS NOT NULL AND ceil(internal_hours*internal_rate_idr+external_hours*external_rate_idr+travel_idr+other_idr)<=budget_limit_idr)));
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['strategic_risk_link','auditor_competency','au_skill_requirement','resource_budget'] LOOP
 EXECUTE format('ALTER TABLE irbiam.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE irbiam.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY entity_scope ON irbiam.%I USING (entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid) WITH CHECK(entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid)',t);
 EXECUTE format('GRANT SELECT,INSERT ON irbiam.%I TO irbiam_app',t);
 EXECUTE format('GRANT UPDATE(status,checker_id,approved_at) ON irbiam.%I TO irbiam_app',t);
END LOOP; END $$;
CREATE FUNCTION irbiam.guard_resource() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE p irbiam.audit_plan%ROWTYPE;
BEGIN
 IF TG_OP='INSERT' THEN IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'draft required' USING ERRCODE='23514'; END IF;
 ELSE IF OLD.status<>'DRAFT' OR NEW.status<>'APPROVED' THEN RAISE EXCEPTION 'invalid transition' USING ERRCODE='23514'; END IF; END IF;
 IF TG_TABLE_NAME='auditor_competency' THEN
 IF NOT EXISTS(SELECT 1 FROM irbiam_identity.account WHERE entity_id=NEW.entity_id AND id=NEW.auditor_id AND role='AUDITOR' AND active) THEN RAISE EXCEPTION 'active auditor required' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='resource_budget' THEN
 SELECT * INTO p FROM irbiam.audit_plan WHERE entity_id=NEW.entity_id AND id=NEW.plan_id;
 IF NOT FOUND OR NEW.internal_hours+NEW.external_hours<>p.planned_hours OR NEW.external_hours>coalesce((p.capacity_input->>'coSourceHours')::numeric,0) THEN RAISE EXCEPTION 'budget hours mismatch' USING ERRCODE='23514'; END IF;
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER strategic_link_guard BEFORE INSERT OR UPDATE ON irbiam.strategic_risk_link FOR EACH ROW EXECUTE FUNCTION irbiam.guard_resource();
CREATE TRIGGER competency_guard BEFORE INSERT OR UPDATE ON irbiam.auditor_competency FOR EACH ROW EXECUTE FUNCTION irbiam.guard_resource();
CREATE TRIGGER requirement_guard BEFORE INSERT OR UPDATE ON irbiam.au_skill_requirement FOR EACH ROW EXECUTE FUNCTION irbiam.guard_resource();
CREATE TRIGGER resource_budget_guard BEFORE INSERT OR UPDATE ON irbiam.resource_budget FOR EACH ROW EXECUTE FUNCTION irbiam.guard_resource();
COMMIT;
