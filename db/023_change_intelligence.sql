BEGIN;
CREATE TABLE irbiam.regulatory_change(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),reference_id uuid NOT NULL,au_id uuid NOT NULL,code text NOT NULL,
 change_summary text NOT NULL,effective_date date NOT NULL,impact text NOT NULL,action_required boolean NOT NULL,evidence_ref text NOT NULL,
 maker_id uuid NOT NULL,checker_id uuid,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED')),created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,code),
 FOREIGN KEY(entity_id,reference_id) REFERENCES irbiam.regulatory_reference(entity_id,id),FOREIGN KEY(entity_id,au_id) REFERENCES irbiam.auditable_unit(entity_id,id),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='DRAFT' AND checker_id IS NULL AND approved_at IS NULL) OR(status='APPROVED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND approved_at IS NOT NULL)));
CREATE TABLE irbiam.assistance_draft(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),engagement_id uuid NOT NULL,code text NOT NULL,
 purpose text NOT NULL CHECK(purpose IN ('AUDIT_PROGRAM','WORKING_PAPER','FINDING_DRAFT','REPORT_DRAFT')),
 model_ref text NOT NULL,source_ref text NOT NULL,draft_text text NOT NULL,review_note text,
 classification text NOT NULL CHECK(classification='SYNTHETIC_ONLY'),maker_id uuid NOT NULL,checker_id uuid,
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','ACCEPTED','REJECTED')),
 created_at timestamptz NOT NULL DEFAULT now(),reviewed_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,engagement_id,code),FOREIGN KEY(entity_id,engagement_id) REFERENCES irbiam.engagement(entity_id,id),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='DRAFT' AND checker_id IS NULL AND reviewed_at IS NULL AND review_note IS NULL) OR(status IN ('ACCEPTED','REJECTED') AND checker_id IS NOT NULL AND checker_id<>maker_id AND reviewed_at IS NOT NULL AND review_note IS NOT NULL)));
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['regulatory_change','assistance_draft'] LOOP
 EXECUTE format('ALTER TABLE irbiam.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE irbiam.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY entity_scope ON irbiam.%I USING (entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid) WITH CHECK(entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid)',t);
 EXECUTE format('GRANT SELECT,INSERT ON irbiam.%I TO irbiam_app',t);
END LOOP; END $$;
GRANT UPDATE(status,checker_id,approved_at) ON irbiam.regulatory_change TO irbiam_app;
GRANT UPDATE(status,checker_id,reviewed_at,review_note) ON irbiam.assistance_draft TO irbiam_app;
CREATE FUNCTION irbiam.guard_reg_change() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM irbiam.regulatory_reference WHERE entity_id=NEW.entity_id AND id=NEW.reference_id AND verification_status='VERIFIED') THEN RAISE EXCEPTION 'reviewed reference required' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'draft required' USING ERRCODE='23514'; END IF;
 ELSE IF OLD.status<>'DRAFT' OR NEW.status<>'APPROVED' THEN RAISE EXCEPTION 'invalid transition' USING ERRCODE='23514'; END IF; END IF;RETURN NEW;
END $$;
CREATE TRIGGER reg_change_guard BEFORE INSERT OR UPDATE ON irbiam.regulatory_change FOR EACH ROW EXECUTE FUNCTION irbiam.guard_reg_change();
ALTER TABLE irbiam.reassessment_signal DROP CONSTRAINT reassessment_signal_signal_type_check;
ALTER TABLE irbiam.reassessment_signal ADD CONSTRAINT reassessment_signal_signal_type_check CHECK(signal_type IN ('RISK_RECURRENCE','CONTROL_FAILURE','MATERIAL_EVENT','APPETITE_BREACH','EMERGING_RISK','REGULATORY_CHANGE'));
CREATE FUNCTION irbiam.signal_reg_change() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF OLD.status='DRAFT' AND NEW.status='APPROVED' AND NEW.action_required THEN
 INSERT INTO irbiam.reassessment_signal(entity_id,au_id,signal_key,signal_type,source_id,detail) VALUES(NEW.entity_id,NEW.au_id,'regulatory:'||NEW.id,'REGULATORY_CHANGE',NEW.id,jsonb_build_object('effective_date',NEW.effective_date,'reference_id',NEW.reference_id)) ON CONFLICT(entity_id,signal_key) DO NOTHING;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER reg_change_signal AFTER UPDATE ON irbiam.regulatory_change FOR EACH ROW EXECUTE FUNCTION irbiam.signal_reg_change();
CREATE FUNCTION irbiam.guard_assistance() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE e irbiam.engagement%ROWTYPE;
BEGIN
 SELECT * INTO e FROM irbiam.engagement WHERE entity_id=NEW.entity_id AND id=NEW.engagement_id FOR UPDATE;
 IF e.status IS DISTINCT FROM 'OPEN' OR e.lead_id IS DISTINCT FROM NEW.maker_id THEN RAISE EXCEPTION 'assigned open engagement required' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'draft required' USING ERRCODE='23514'; END IF;
 ELSE IF OLD.status<>'DRAFT' OR NEW.status NOT IN ('ACCEPTED','REJECTED') THEN RAISE EXCEPTION 'invalid review transition' USING ERRCODE='23514'; END IF; END IF;RETURN NEW;
END $$;
CREATE TRIGGER assistance_guard BEFORE INSERT OR UPDATE ON irbiam.assistance_draft FOR EACH ROW EXECUTE FUNCTION irbiam.guard_assistance();
COMMIT;
