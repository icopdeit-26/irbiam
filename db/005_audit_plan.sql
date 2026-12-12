BEGIN;
ALTER TABLE irbiam_identity.account DROP CONSTRAINT account_role_check;
ALTER TABLE irbiam_identity.account ADD CONSTRAINT account_role_check CHECK(role IN ('MASTER_ADMIN','RISK_REPORTER','RISK_VALIDATOR','ACCOUNTING','ACCOUNTING_REVIEWER','AUDITOR','CAE','BOARD_REVIEWER','VIEWER'));
CREATE TABLE irbiam.audit_plan(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),plan_year integer NOT NULL CHECK(plan_year BETWEEN 2000 AND 2200),
 version integer NOT NULL CHECK(version>0),available_hours numeric(12,2) NOT NULL CHECK(available_hours>=0),mandatory_hours numeric(12,2) NOT NULL CHECK(mandatory_hours>=0),planned_hours numeric(12,2) NOT NULL CHECK(planned_hours>=0 AND planned_hours<=available_hours),
 approval_blocked boolean GENERATED ALWAYS AS (mandatory_hours>available_hours) STORED,
 capacity_input jsonb NOT NULL, rationale text NOT NULL, maker_id uuid NOT NULL,checker_id uuid,
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED')),
 created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,plan_year,version),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),
 FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='DRAFT' AND checker_id IS NULL AND approved_at IS NULL) OR (status='APPROVED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND approved_at IS NOT NULL AND mandatory_hours<=available_hours)));
CREATE TABLE irbiam.audit_plan_item(
 entity_id uuid NOT NULL,plan_id uuid NOT NULL,au_id uuid NOT NULL,assessment_id uuid NOT NULL,
 rank integer NOT NULL CHECK(rank>0),mandatory boolean NOT NULL,due boolean NOT NULL,
 hours numeric(12,2) NOT NULL CHECK(hours>=0),disposition text NOT NULL CHECK(disposition IN ('Planned','Not Due','Mandatory – Unresolved','Deferred – Resource Gap')),
 PRIMARY KEY(entity_id,plan_id,au_id),UNIQUE(entity_id,plan_id,rank),
 FOREIGN KEY(entity_id,plan_id) REFERENCES irbiam.audit_plan(entity_id,id),
 FOREIGN KEY(entity_id,au_id) REFERENCES irbiam.auditable_unit(entity_id,id),
 FOREIGN KEY(entity_id,assessment_id) REFERENCES irbiam.assessment(entity_id,id));
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['audit_plan','audit_plan_item'] LOOP
  EXECUTE format('ALTER TABLE irbiam.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE irbiam.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY entity_scope ON irbiam.%I USING (entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid) WITH CHECK(entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid)',t);
 END LOOP;
END $$;
GRANT SELECT,INSERT ON irbiam.audit_plan,irbiam.audit_plan_item TO irbiam_app;
GRANT UPDATE(status,checker_id,approved_at) ON irbiam.audit_plan TO irbiam_app;
CREATE FUNCTION irbiam.guard_plan_item() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE pstatus text; a irbiam.assessment%ROWTYPE;
BEGIN
 SELECT status INTO pstatus FROM irbiam.audit_plan WHERE entity_id=NEW.entity_id AND id=NEW.plan_id FOR UPDATE;
 IF pstatus IS DISTINCT FROM 'DRAFT' THEN RAISE EXCEPTION 'draft plan required' USING ERRCODE='23514'; END IF;
 SELECT * INTO a FROM irbiam.assessment WHERE entity_id=NEW.entity_id AND id=NEW.assessment_id AND status='APPROVED';
 IF NOT FOUND OR a.au_id<>NEW.au_id OR (a.inputs->>'mandatory')::boolean IS DISTINCT FROM NEW.mandatory THEN RAISE EXCEPTION 'assessment mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER plan_item_guard BEFORE INSERT ON irbiam.audit_plan_item FOR EACH ROW EXECUTE FUNCTION irbiam.guard_plan_item();
CREATE FUNCTION irbiam.guard_plan() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE p numeric;m numeric;n integer;u integer;bad integer;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'draft plan required' USING ERRCODE='23514'; END IF;
 ELSE
  IF OLD.status<>'DRAFT' OR NEW.status<>'APPROVED' OR NEW.available_hours<>OLD.available_hours OR NEW.mandatory_hours<>OLD.mandatory_hours OR NEW.planned_hours<>OLD.planned_hours OR NEW.capacity_input<>OLD.capacity_input OR NEW.rationale<>OLD.rationale OR NEW.maker_id<>OLD.maker_id OR NEW.entity_id<>OLD.entity_id OR NEW.plan_year<>OLD.plan_year OR NEW.version<>OLD.version THEN RAISE EXCEPTION 'invalid plan transition' USING ERRCODE='23514'; END IF;
  SELECT coalesce(sum(hours) FILTER(WHERE disposition='Planned'),0),coalesce(sum(hours) FILTER(WHERE mandatory),0),count(*),count(*) FILTER(WHERE mandatory AND disposition<>'Planned') INTO p,m,n,bad FROM irbiam.audit_plan_item WHERE entity_id=NEW.entity_id AND plan_id=NEW.id;
  SELECT count(*) INTO u FROM irbiam.auditable_unit WHERE entity_id=NEW.entity_id;
  IF p<>NEW.planned_hours OR m<>NEW.mandatory_hours OR m>NEW.available_hours OR n=0 OR n<>u OR bad>0 THEN RAISE EXCEPTION 'plan coverage or capacity mismatch' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER plan_guard BEFORE INSERT OR UPDATE ON irbiam.audit_plan FOR EACH ROW EXECUTE FUNCTION irbiam.guard_plan();
COMMIT;
