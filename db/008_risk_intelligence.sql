BEGIN;
CREATE TABLE irbiam.risk_observation(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),risk_id uuid NOT NULL,control_id uuid,
 kind text NOT NULL CHECK(kind IN ('RCSA','KRI','KCI','APPETITE')),metric_code text NOT NULL,period_date date NOT NULL,
 actual numeric(24,6) NOT NULL,amber_limit numeric(24,6),red_limit numeric(24,6),direction text,
 rating text GENERATED ALWAYS AS (CASE WHEN kind='RCSA' THEN 'SCORE' WHEN direction='HIGH_BAD' AND actual>=red_limit OR direction='LOW_BAD' AND actual<=red_limit THEN 'RED' WHEN direction='HIGH_BAD' AND actual>=amber_limit OR direction='LOW_BAD' AND actual<=amber_limit THEN 'AMBER' ELSE 'GREEN' END) STORED,
 evidence_ref text NOT NULL,maker_id uuid NOT NULL,checker_id uuid,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','VALIDATED')),
 created_at timestamptz NOT NULL DEFAULT now(),validated_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,risk_id,kind,metric_code,period_date),
 FOREIGN KEY(entity_id,risk_id) REFERENCES irbiam.risk(entity_id,id),FOREIGN KEY(entity_id,control_id) REFERENCES irbiam.control(entity_id,id),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((kind='RCSA' AND actual BETWEEN 1 AND 5 AND amber_limit IS NULL AND red_limit IS NULL AND direction IS NULL) OR (kind<>'RCSA' AND direction IS NOT NULL AND amber_limit IS NOT NULL AND red_limit IS NOT NULL AND ((direction='HIGH_BAD' AND amber_limit<red_limit) OR (direction='LOW_BAD' AND amber_limit>red_limit)))),
 CHECK((status='DRAFT' AND checker_id IS NULL AND validated_at IS NULL) OR(status='VALIDATED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND validated_at IS NOT NULL)));
CREATE TABLE irbiam.assurance_review(
 entity_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),au_id uuid NOT NULL,period_date date NOT NULL,
 provider text NOT NULL,first_line integer NOT NULL CHECK(first_line BETWEEN 0 AND 3),second_line integer NOT NULL CHECK(second_line BETWEEN 0 AND 3),
 skai integer NOT NULL CHECK(skai BETWEEN 0 AND 3),external_coverage integer NOT NULL CHECK(external_coverage BETWEEN 0 AND 3),
 independence integer NOT NULL CHECK(independence BETWEEN 1 AND 5),competency integer NOT NULL CHECK(competency BETWEEN 1 AND 5),methodology integer NOT NULL CHECK(methodology BETWEEN 1 AND 5),evidence_quality integer NOT NULL CHECK(evidence_quality BETWEEN 1 AND 5),reporting integer NOT NULL CHECK(reporting BETWEEN 1 AND 5),
 required_assurance numeric(6,2) NOT NULL CHECK(required_assurance>0),evidence_ref text NOT NULL,
 maker_id uuid NOT NULL,checker_id uuid,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED')),
 created_at timestamptz NOT NULL DEFAULT now(),approved_at timestamptz,
 PRIMARY KEY(entity_id,id),UNIQUE(entity_id,au_id,period_date),
 FOREIGN KEY(entity_id,au_id) REFERENCES irbiam.auditable_unit(entity_id,id),
 FOREIGN KEY(entity_id,maker_id) REFERENCES irbiam_identity.account(entity_id,id),FOREIGN KEY(entity_id,checker_id) REFERENCES irbiam_identity.account(entity_id,id),
 CHECK((status='DRAFT' AND checker_id IS NULL AND approved_at IS NULL) OR(status='APPROVED' AND checker_id IS NOT NULL AND checker_id<>maker_id AND approved_at IS NOT NULL)));
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['risk_observation','assurance_review'] LOOP
 EXECUTE format('ALTER TABLE irbiam.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE irbiam.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY entity_scope ON irbiam.%I USING (entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid) WITH CHECK(entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid)',t);
END LOOP; END $$;
GRANT SELECT,INSERT ON irbiam.risk_observation,irbiam.assurance_review TO irbiam_app;
GRANT UPDATE(status,checker_id,validated_at) ON irbiam.risk_observation TO irbiam_app;
GRANT UPDATE(status,checker_id,approved_at) ON irbiam.assurance_review TO irbiam_app;
CREATE FUNCTION irbiam.guard_observation() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF NEW.control_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM irbiam.control WHERE entity_id=NEW.entity_id AND id=NEW.control_id AND risk_id=NEW.risk_id) THEN RAISE EXCEPTION 'control risk mismatch' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'draft required' USING ERRCODE='23514'; END IF;
 ELSE IF OLD.status<>'DRAFT' OR NEW.status<>'VALIDATED' THEN RAISE EXCEPTION 'invalid observation transition' USING ERRCODE='23514'; END IF; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER observation_guard BEFORE INSERT OR UPDATE ON irbiam.risk_observation FOR EACH ROW EXECUTE FUNCTION irbiam.guard_observation();
CREATE FUNCTION irbiam.guard_assurance() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
BEGIN
 IF TG_OP='INSERT' THEN IF NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'draft required' USING ERRCODE='23514'; END IF;
 ELSE IF OLD.status<>'DRAFT' OR NEW.status<>'APPROVED' THEN RAISE EXCEPTION 'invalid assurance transition' USING ERRCODE='23514'; END IF; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assurance_guard BEFORE INSERT OR UPDATE ON irbiam.assurance_review FOR EACH ROW EXECUTE FUNCTION irbiam.guard_assurance();
COMMIT;
