BEGIN;
ALTER TABLE irbiam_identity.account DROP CONSTRAINT account_role_check;
ALTER TABLE irbiam_identity.account ADD CONSTRAINT account_role_check CHECK(role IN ('MASTER_ADMIN','RISK_REPORTER','RISK_VALIDATOR','ACCOUNTING','ACCOUNTING_REVIEWER','AUDITOR','CAE','BOARD_REVIEWER','AUDITEE','VIEWER'));
CREATE TABLE irbiam.engagement(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),plan_id uuid NOT NULL,au_id uuid NOT NULL,
 code text NOT NULL,objective text NOT NULL,scope text NOT NULL,lead_id uuid NOT NULL,auditee_id uuid NOT NULL,maker_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','REPORTED','CLOSED')),
 report_ref text,reported_at timestamptz,closed_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,code),UNIQUE(entity_id,plan_id,au_id),CHECK(lead_id<>auditee_id AND lead_id<>maker_id),
 FOREIGN KEY(entity_id,plan_id,au_id) REFERENCES irbiam.audit_plan_item(entity_id,plan_id,au_id),
 FOREIGN KEY(entity_id,lead_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,auditee_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='OPEN' AND report_ref IS NULL AND reported_at IS NULL AND closed_at IS NULL) OR (status='REPORTED' AND report_ref IS NOT NULL AND reported_at IS NOT NULL AND closed_at IS NULL) OR (status='CLOSED' AND report_ref IS NOT NULL AND reported_at IS NOT NULL AND closed_at IS NOT NULL)));
CREATE TABLE irbiam.working_paper(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),engagement_id uuid NOT NULL,code text NOT NULL,
 procedure_text text NOT NULL,evidence_ref text NOT NULL,conclusion text NOT NULL,maker_id uuid NOT NULL,checker_id uuid,
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','SUBMITTED','APPROVED')),
 created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,engagement_id,code),UNIQUE(entity_id,engagement_id,id),
 FOREIGN KEY(entity_id,engagement_id) REFERENCES irbiam.engagement(entity_id,id),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status IN ('DRAFT','SUBMITTED') AND checker_id IS NULL AND approved_at IS NULL) OR (status='APPROVED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND approved_at IS NOT NULL)));
CREATE TABLE irbiam.finding(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),engagement_id uuid NOT NULL,paper_id uuid NOT NULL,
 code text NOT NULL,condition_text text NOT NULL,criteria text NOT NULL,cause text NOT NULL,consequence text NOT NULL,corrective_action text NOT NULL,
 rating text NOT NULL CHECK(rating IN ('LOW','MEDIUM','HIGH','CRITICAL')),due_date date NOT NULL,maker_id uuid NOT NULL,owner_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','OPEN','SUBMITTED','CLOSED')),reviewer_id uuid,
 remediation_ref text,submitted_at timestamptz,validator_id uuid,closed_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,engagement_id,code),
 FOREIGN KEY(entity_id,engagement_id,paper_id) REFERENCES irbiam.working_paper(entity_id,engagement_id,id),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,owner_id) REFERENCES irbiam_identity.account(entity_id,id),
 FOREIGN KEY(entity_id,reviewer_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,validator_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK(maker_id<>owner_id),CHECK(reviewer_id IS NULL OR reviewer_id<>maker_id),CHECK(validator_id IS NULL OR validator_id<>owner_id),
 CHECK((status='DRAFT' AND reviewer_id IS NULL AND remediation_ref IS NULL AND submitted_at IS NULL AND validator_id IS NULL AND closed_at IS NULL) OR
 (status='OPEN' AND reviewer_id IS NOT NULL AND remediation_ref IS NULL AND submitted_at IS NULL AND validator_id IS NULL AND closed_at IS NULL) OR
 (status='SUBMITTED' AND reviewer_id IS NOT NULL AND remediation_ref IS NOT NULL AND submitted_at IS NOT NULL AND validator_id IS NULL AND closed_at IS NULL) OR
 (status='CLOSED' AND reviewer_id IS NOT NULL AND remediation_ref IS NOT NULL AND submitted_at IS NOT NULL AND validator_id IS NOT NULL AND closed_at IS NOT NULL)));
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['engagement','working_paper','finding'] LOOP
  EXECUTE format('ALTER TABLE irbiam.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE irbiam.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY entity_scope ON irbiam.%I USING (entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid) WITH CHECK(entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid)',t);
 END LOOP;
END $$;
GRANT SELECT,INSERT ON irbiam.engagement,irbiam.working_paper,irbiam.finding TO irbiam_app;
GRANT UPDATE(status,report_ref,reported_at,closed_at) ON irbiam.engagement TO irbiam_app;
GRANT UPDATE(status,checker_id,approved_at) ON irbiam.working_paper TO irbiam_app;
GRANT UPDATE(status,reviewer_id,remediation_ref,submitted_at,validator_id,closed_at) ON irbiam.finding TO irbiam_app;
CREATE FUNCTION irbiam.guard_engagement() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'OPEN' OR NOT EXISTS(SELECT 1 FROM irbiam.audit_plan p JOIN irbiam.audit_plan_item i ON i.entity_id=p.entity_id AND i.plan_id=p.id WHERE p.entity_id=NEW.entity_id AND p.id=NEW.plan_id AND p.status='APPROVED' AND i.au_id=NEW.au_id AND i.disposition='Planned' AND NOT EXISTS(SELECT 1 FROM irbiam.plan_change x WHERE x.entity_id=p.entity_id AND x.old_plan_id=p.id AND x.status='APPROVED')) OR NOT EXISTS(SELECT 1 FROM irbiam_identity.account WHERE id=NEW.lead_id AND entity_id=NEW.entity_id AND role='AUDITOR' AND active) OR NOT EXISTS(SELECT 1 FROM irbiam_identity.account WHERE id=NEW.auditee_id AND entity_id=NEW.entity_id AND role='AUDITEE' AND active) THEN RAISE EXCEPTION 'approved current planned AU and valid assignment required' USING ERRCODE='23514'; END IF;
 ELSE
  IF OLD.status='OPEN' AND NEW.status='REPORTED' THEN
   IF NOT EXISTS(SELECT 1 FROM irbiam.working_paper WHERE entity_id=NEW.entity_id AND engagement_id=NEW.id) OR EXISTS(SELECT 1 FROM irbiam.working_paper WHERE entity_id=NEW.entity_id AND engagement_id=NEW.id AND status<>'APPROVED') OR EXISTS(SELECT 1 FROM irbiam.finding WHERE entity_id=NEW.entity_id AND engagement_id=NEW.id AND status='DRAFT') THEN RAISE EXCEPTION 'papers and findings must be reviewed' USING ERRCODE='23514'; END IF;
  ELSIF OLD.status='REPORTED' AND NEW.status='CLOSED' THEN
   IF NEW.report_ref<>OLD.report_ref OR NEW.reported_at<>OLD.reported_at OR EXISTS(SELECT 1 FROM irbiam.finding WHERE entity_id=NEW.entity_id AND engagement_id=NEW.id AND status<>'CLOSED') THEN RAISE EXCEPTION 'unresolved findings' USING ERRCODE='23514'; END IF;
  ELSE RAISE EXCEPTION 'invalid engagement transition' USING ERRCODE='23514'; END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER engagement_guard BEFORE INSERT OR UPDATE ON irbiam.engagement FOR EACH ROW EXECUTE FUNCTION irbiam.guard_engagement();
CREATE FUNCTION irbiam.guard_paper() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE e irbiam.engagement%ROWTYPE;
BEGIN
 SELECT * INTO e FROM irbiam.engagement WHERE entity_id=NEW.entity_id AND id=NEW.engagement_id FOR UPDATE;
 IF e.status IS DISTINCT FROM 'OPEN' OR e.lead_id<>NEW.maker_id THEN RAISE EXCEPTION 'assigned open engagement required' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'draft required' USING ERRCODE='23514'; END IF;
 ELSE IF NOT ((OLD.status='DRAFT' AND NEW.status='SUBMITTED') OR (OLD.status='SUBMITTED' AND NEW.status='APPROVED')) THEN RAISE EXCEPTION 'invalid paper transition' USING ERRCODE='23514'; END IF; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER paper_guard BEFORE INSERT OR UPDATE ON irbiam.working_paper FOR EACH ROW EXECUTE FUNCTION irbiam.guard_paper();
CREATE FUNCTION irbiam.guard_finding() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE e irbiam.engagement%ROWTYPE;
BEGIN
 SELECT * INTO e FROM irbiam.engagement WHERE entity_id=NEW.entity_id AND id=NEW.engagement_id FOR UPDATE;
 IF e.lead_id<>NEW.maker_id OR e.auditee_id<>NEW.owner_id OR NOT EXISTS(SELECT 1 FROM irbiam.working_paper WHERE entity_id=NEW.entity_id AND engagement_id=NEW.engagement_id AND id=NEW.paper_id AND status='APPROVED') THEN RAISE EXCEPTION 'approved paper and assigned actors required' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
 IF NEW.status<>'DRAFT' OR e.status<>'OPEN' THEN RAISE EXCEPTION 'open engagement required' USING ERRCODE='23514'; END IF;
 ELSE
 IF NOT ((OLD.status='DRAFT' AND NEW.status='OPEN' AND e.status='OPEN') OR (OLD.status='OPEN' AND NEW.status='SUBMITTED' AND e.status='REPORTED') OR (OLD.status='SUBMITTED' AND NEW.status='CLOSED' AND e.status='REPORTED')) THEN RAISE EXCEPTION 'invalid finding transition' USING ERRCODE='23514'; END IF;
 IF OLD.reviewer_id IS NOT NULL AND NEW.reviewer_id IS DISTINCT FROM OLD.reviewer_id THEN RAISE EXCEPTION 'review history immutable' USING ERRCODE='23514'; END IF;
 IF OLD.remediation_ref IS NOT NULL AND (NEW.remediation_ref IS DISTINCT FROM OLD.remediation_ref OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at) THEN RAISE EXCEPTION 'remediation evidence immutable' USING ERRCODE='23514'; END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER finding_guard BEFORE INSERT OR UPDATE ON irbiam.finding FOR EACH ROW EXECUTE FUNCTION irbiam.guard_finding();
COMMIT;
