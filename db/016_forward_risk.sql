BEGIN;
CREATE TABLE irbiam.monthly_risk_profile(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),period_date date NOT NULL CHECK(extract(day FROM period_date)=1),
 credit integer NOT NULL CHECK(credit BETWEEN 1 AND 5),market integer NOT NULL CHECK(market BETWEEN 1 AND 5),liquidity integer NOT NULL CHECK(liquidity BETWEEN 1 AND 5),operational integer NOT NULL CHECK(operational BETWEEN 1 AND 5),legal integer NOT NULL CHECK(legal BETWEEN 1 AND 5),reputation integer NOT NULL CHECK(reputation BETWEEN 1 AND 5),strategic integer NOT NULL CHECK(strategic BETWEEN 1 AND 5),compliance integer NOT NULL CHECK(compliance BETWEEN 1 AND 5),kpmr integer NOT NULL CHECK(kpmr BETWEEN 1 AND 5),
 composite_inherent numeric GENERATED ALWAYS AS ((credit+market+liquidity+operational+legal+reputation+strategic+compliance)::numeric/8) STORED,
 composite_profile integer GENERATED ALWAYS AS (round((credit+market+liquidity+operational+legal+reputation+strategic+compliance)::numeric/16+kpmr::numeric/2)::integer) STORED,
 comparison_id uuid,delta_3m integer,comparison_note text,
 evidence_ref text NOT NULL,maker_id uuid NOT NULL,checker_id uuid,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED')),created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,period_date),FOREIGN KEY(entity_id,comparison_id) REFERENCES irbiam.monthly_risk_profile(entity_id,id),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='DRAFT' AND checker_id IS NULL AND approved_at IS NULL AND comparison_id IS NULL AND delta_3m IS NULL AND comparison_note IS NULL) OR(status='APPROVED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND approved_at IS NOT NULL AND comparison_note IS NOT NULL AND ((comparison_id IS NULL AND delta_3m IS NULL) OR(comparison_id IS NOT NULL AND delta_3m IS NOT NULL)))));
CREATE TABLE irbiam.emerging_risk(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),au_id uuid NOT NULL,code text NOT NULL,name text NOT NULL,description text NOT NULL,period_date date NOT NULL CHECK(extract(day FROM period_date)=1),
 likelihood integer NOT NULL CHECK(likelihood BETWEEN 1 AND 5),impact integer NOT NULL CHECK(impact BETWEEN 1 AND 5),velocity integer NOT NULL CHECK(velocity BETWEEN 1 AND 5),preparedness integer NOT NULL CHECK(preparedness BETWEEN 1 AND 5),
 raw_score numeric GENERATED ALWAYS AS (likelihood*impact*(1+(velocity-3)*0.1)*(1+(3-preparedness)*0.1)) STORED,
 score numeric GENERATED ALWAYS AS (least(100,likelihood*impact*(1+(velocity-3)*0.1)*(1+(3-preparedness)*0.1)*4)) STORED,
 leading_indicator text NOT NULL,trigger_observed boolean NOT NULL,owner_ref text NOT NULL,horizon text NOT NULL,evidence_ref text NOT NULL,
 maker_id uuid NOT NULL,checker_id uuid,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED')),created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,code,period_date),FOREIGN KEY(entity_id,au_id) REFERENCES irbiam.auditable_unit(entity_id,id),FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='DRAFT' AND checker_id IS NULL AND approved_at IS NULL) OR(status='APPROVED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND approved_at IS NOT NULL)));
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['monthly_risk_profile','emerging_risk'] LOOP
 EXECUTE format('ALTER TABLE irbiam.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE irbiam.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY entity_scope ON irbiam.%I USING (entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid) WITH CHECK(entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid)',t);
END LOOP; END $$;
GRANT SELECT,INSERT ON irbiam.monthly_risk_profile,irbiam.emerging_risk TO irbiam_app;
GRANT UPDATE(status,checker_id,approved_at,comparison_id,delta_3m,comparison_note) ON irbiam.monthly_risk_profile TO irbiam_app;
GRANT UPDATE(status,checker_id,approved_at) ON irbiam.emerging_risk TO irbiam_app;
CREATE FUNCTION irbiam.guard_forward_risk() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE previous irbiam.monthly_risk_profile%ROWTYPE;
BEGIN
 IF TG_OP='INSERT' THEN IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'draft required' USING ERRCODE='23514'; END IF;
 ELSE
 IF OLD.status<>'DRAFT' OR NEW.status<>'APPROVED' THEN RAISE EXCEPTION 'invalid transition' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='monthly_risk_profile' THEN
 SELECT * INTO previous FROM irbiam.monthly_risk_profile WHERE entity_id=NEW.entity_id AND period_date=(NEW.period_date-interval '3 months')::date AND status='APPROVED';
 IF FOUND THEN NEW.comparison_id=previous.id;NEW.delta_3m=round((NEW.credit+NEW.market+NEW.liquidity+NEW.operational+NEW.legal+NEW.reputation+NEW.strategic+NEW.compliance)::numeric/16+NEW.kpmr::numeric/2)::integer-previous.composite_profile;NEW.comparison_note='APPROVED_3_MONTH_BASELINE';
 ELSE NEW.comparison_id=NULL;NEW.delta_3m=NULL;NEW.comparison_note='MISSING_APPROVED_3_MONTH_BASELINE'; END IF;
 END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER monthly_profile_guard BEFORE INSERT OR UPDATE ON irbiam.monthly_risk_profile FOR EACH ROW EXECUTE FUNCTION irbiam.guard_forward_risk();
CREATE TRIGGER emerging_guard BEFORE INSERT OR UPDATE ON irbiam.emerging_risk FOR EACH ROW EXECUTE FUNCTION irbiam.guard_forward_risk();
ALTER TABLE irbiam.reassessment_signal DROP CONSTRAINT reassessment_signal_signal_type_check;
ALTER TABLE irbiam.reassessment_signal ADD CONSTRAINT reassessment_signal_signal_type_check CHECK(signal_type IN ('RISK_RECURRENCE','CONTROL_FAILURE','MATERIAL_EVENT','APPETITE_BREACH','EMERGING_RISK'));
CREATE FUNCTION irbiam.signal_emerging() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF OLD.status='DRAFT' AND NEW.status='APPROVED' AND NEW.trigger_observed THEN
 INSERT INTO irbiam.reassessment_signal(entity_id,au_id,signal_key,signal_type,source_id,detail) VALUES(NEW.entity_id,NEW.au_id,'emerging:'||NEW.id,'EMERGING_RISK',NEW.id,jsonb_build_object('score',NEW.score,'period',NEW.period_date,'indicator',NEW.leading_indicator)) ON CONFLICT(entity_id,signal_key) DO NOTHING;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER emerging_signal AFTER UPDATE ON irbiam.emerging_risk FOR EACH ROW EXECUTE FUNCTION irbiam.signal_emerging();
COMMIT;
