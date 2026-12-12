BEGIN;
CREATE TABLE irbiam.red_dossier(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),event_id uuid NOT NULL,impact_id uuid NOT NULL,process_id uuid NOT NULL,primary_taxonomy_id uuid NOT NULL,secondary_taxonomy_id uuid,
 title text,description text NOT NULL CHECK(length(trim(description))>0),location text NOT NULL,product text,application text NOT NULL,
 discovered_at timestamptz NOT NULL,reported_at timestamptz NOT NULL,loss_recognition_date date,
 flags text[] NOT NULL DEFAULT '{}',basel_type text NOT NULL CHECK(basel_type IN ('ET1','ET2','ET3','ET4','ET5','ET6','ET7')),
 root_category text NOT NULL,owner_ref text NOT NULL,action_ref text,due_date date NOT NULL,evidence_ref text NOT NULL,
 confidentiality text NOT NULL CHECK(confidentiality IN ('PUBLIC','INTERNAL','CONFIDENTIAL','STRICTLY_CONFIDENTIAL')),
 report_lag_days integer NOT NULL CHECK(report_lag_days>=0),calendar_timely boolean NOT NULL,initial_report_due timestamptz NOT NULL,severity_timely boolean NOT NULL,
 assessment_required boolean NOT NULL,policy_snapshot jsonb NOT NULL,
 maker_id uuid NOT NULL,checker_id uuid,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','VALIDATED')),created_at timestamptz NOT NULL DEFAULT now(),validated_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,event_id),CHECK(discovered_at<=reported_at),CHECK(secondary_taxonomy_id IS NULL OR secondary_taxonomy_id<>primary_taxonomy_id),
 FOREIGN KEY(entity_id,event_id) REFERENCES irbiam.risk_event(entity_id,id),FOREIGN KEY(entity_id,impact_id) REFERENCES irbiam.incident_impact(entity_id,id),FOREIGN KEY(entity_id,process_id) REFERENCES irbiam.business_process(entity_id,id),
 FOREIGN KEY(entity_id,primary_taxonomy_id) REFERENCES irbiam.risk_taxonomy(entity_id,id),FOREIGN KEY(entity_id,secondary_taxonomy_id) REFERENCES irbiam.risk_taxonomy(entity_id,id),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='DRAFT' AND checker_id IS NULL AND validated_at IS NULL) OR(status='VALIDATED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND validated_at IS NOT NULL)));
CREATE TABLE irbiam.escalation_task(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),dossier_id uuid NOT NULL,
 recipient_role text NOT NULL CHECK(recipient_role IN ('RISK_VALIDATOR','CAE','COMPLIANCE_REVIEWER','BOARD_REVIEWER')),
 task_type text NOT NULL CHECK(task_type IN ('ORM_REVIEW','SKAI_NOTICE','REGULATORY_ASSESSMENT','GOVERNANCE_NOTICE')),
 due_at timestamptz NOT NULL,status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','ACKNOWLEDGED')),
 decision text,decision_reason text,acknowledged_by uuid,acknowledged_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,dossier_id,task_type),
 FOREIGN KEY(entity_id,dossier_id) REFERENCES irbiam.red_dossier(entity_id,id),FOREIGN KEY(entity_id,acknowledged_by) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='OPEN' AND acknowledged_by IS NULL AND acknowledged_at IS NULL AND decision IS NULL AND decision_reason IS NULL) OR(status='ACKNOWLEDGED' AND acknowledged_by IS NOT NULL AND acknowledged_at IS NOT NULL AND decision IS NOT NULL AND decision_reason IS NOT NULL)),
 CHECK(decision IS NULL OR (task_type='REGULATORY_ASSESSMENT' AND decision IN ('REPORT_REQUIRED','NOT_REQUIRED','FURTHER_REVIEW')) OR(task_type<>'REGULATORY_ASSESSMENT' AND decision='ACKNOWLEDGED')));
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['red_dossier','escalation_task'] LOOP
 EXECUTE format('ALTER TABLE irbiam.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE irbiam.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY entity_scope ON irbiam.%I USING (entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid) WITH CHECK(entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid)',t);
END LOOP; END $$;
GRANT SELECT,INSERT ON irbiam.red_dossier,irbiam.escalation_task TO irbiam_app;
GRANT UPDATE(status,checker_id,validated_at) ON irbiam.red_dossier TO irbiam_app;
GRANT UPDATE(status,decision,decision_reason,acknowledged_by,acknowledged_at) ON irbiam.escalation_task TO irbiam_app;
CREATE FUNCTION irbiam.guard_dossier() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM irbiam.risk_event e JOIN irbiam.incident_impact i ON i.entity_id=e.entity_id AND i.event_id=e.id JOIN irbiam.risk r ON r.entity_id=e.entity_id AND r.id=e.risk_id JOIN irbiam.business_process p ON p.entity_id=r.entity_id AND p.au_id=r.au_id JOIN irbiam.risk_taxonomy_assignment a ON a.entity_id=r.entity_id AND a.risk_id=r.id WHERE e.entity_id=NEW.entity_id AND e.id=NEW.event_id AND e.status='VALIDATED' AND i.id=NEW.impact_id AND i.status='VALIDATED' AND p.id=NEW.process_id AND a.taxonomy_id=NEW.primary_taxonomy_id AND a.status='APPROVED' AND e.occurred_at<=NEW.discovered_at AND NEW.reported_at<=e.reported_at AND ((e.event_type='LOSS' AND e.gross_idr>0 AND i.failed_control_id IS NOT NULL AND NEW.loss_recognition_date IS NOT NULL) OR(e.event_type<>'LOSS' AND e.gross_idr=0))) THEN RAISE EXCEPTION 'invalid event, impact, timeline or classification linkage' USING ERRCODE='23514'; END IF;
 IF NEW.secondary_taxonomy_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM irbiam.risk_taxonomy WHERE entity_id=NEW.entity_id AND id=NEW.secondary_taxonomy_id AND status='APPROVED') THEN RAISE EXCEPTION 'approved secondary taxonomy required' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'draft required' USING ERRCODE='23514'; END IF;
 ELSE IF OLD.status<>'DRAFT' OR NEW.status<>'VALIDATED' THEN RAISE EXCEPTION 'invalid dossier transition' USING ERRCODE='23514'; END IF; END IF;RETURN NEW;
END $$;
CREATE TRIGGER dossier_guard BEFORE INSERT OR UPDATE ON irbiam.red_dossier FOR EACH ROW EXECUTE FUNCTION irbiam.guard_dossier();
CREATE FUNCTION irbiam.guard_escalation() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM irbiam.red_dossier WHERE entity_id=NEW.entity_id AND id=NEW.dossier_id AND status='VALIDATED') THEN RAISE EXCEPTION 'validated dossier required' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN IF NEW.status<>'OPEN' THEN RAISE EXCEPTION 'open task required' USING ERRCODE='23514'; END IF;
 ELSE IF OLD.status<>'OPEN' OR NEW.status<>'ACKNOWLEDGED' OR NOT EXISTS(SELECT 1 FROM irbiam_identity.account WHERE entity_id=NEW.entity_id AND id=NEW.acknowledged_by AND role=NEW.recipient_role AND active) THEN RAISE EXCEPTION 'invalid escalation acknowledgement' USING ERRCODE='23514'; END IF; END IF;RETURN NEW;
END $$;
CREATE TRIGGER escalation_guard BEFORE INSERT OR UPDATE ON irbiam.escalation_task FOR EACH ROW EXECUTE FUNCTION irbiam.guard_escalation();
COMMIT;
