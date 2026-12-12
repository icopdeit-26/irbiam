-- Candidate schema. Runtime roles and server-side identity integration remain required.
BEGIN;
CREATE SCHEMA irbiam;
CREATE TABLE irbiam.entity(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name text NOT NULL);
CREATE TABLE irbiam.organization_unit(entity_id uuid REFERENCES irbiam.entity(id),id uuid DEFAULT gen_random_uuid(),code text NOT NULL,name text NOT NULL,PRIMARY KEY(entity_id,id),UNIQUE(entity_id,code));
CREATE TABLE irbiam.auditable_unit(entity_id uuid,id uuid DEFAULT gen_random_uuid(),code text NOT NULL,name text NOT NULL,org_id uuid NOT NULL,PRIMARY KEY(entity_id,id),UNIQUE(entity_id,code),FOREIGN KEY(entity_id,org_id) REFERENCES irbiam.organization_unit(entity_id,id));
CREATE TABLE irbiam.risk(entity_id uuid,id uuid DEFAULT gen_random_uuid(),code text NOT NULL,name text NOT NULL,au_id uuid NOT NULL,PRIMARY KEY(entity_id,id),UNIQUE(entity_id,code),FOREIGN KEY(entity_id,au_id) REFERENCES irbiam.auditable_unit(entity_id,id));
CREATE TABLE irbiam.control(entity_id uuid,id uuid DEFAULT gen_random_uuid(),code text NOT NULL,name text NOT NULL,risk_id uuid NOT NULL,PRIMARY KEY(entity_id,id),UNIQUE(entity_id,code),FOREIGN KEY(entity_id,risk_id) REFERENCES irbiam.risk(entity_id,id));
CREATE TABLE irbiam.risk_event(entity_id uuid,id uuid DEFAULT gen_random_uuid(),code text NOT NULL,risk_id uuid NOT NULL,event_type text NOT NULL CHECK(event_type IN ('LOSS','NEAR_MISS','NON_LOSS')),occurred_at timestamptz NOT NULL,reported_at timestamptz NOT NULL CHECK(reported_at>=occurred_at),gross_idr numeric(24,0) NOT NULL CHECK(gross_idr>=0),potential_idr numeric(24,0) NOT NULL CHECK(potential_idr>=0),CHECK(event_type='LOSS' OR gross_idr=0),PRIMARY KEY(entity_id,id),UNIQUE(entity_id,code),FOREIGN KEY(entity_id,risk_id) REFERENCES irbiam.risk(entity_id,id));
CREATE TABLE irbiam.gl_reconciliation(entity_id uuid,id uuid DEFAULT gen_random_uuid(),event_id uuid NOT NULL,gl_reference text NOT NULL,booked_idr numeric(24,0) NOT NULL CHECK(booked_idr>=0),registered_idr numeric(24,0) NOT NULL CHECK(registered_idr>=0),difference_idr numeric(25,0) GENERATED ALWAYS AS (booked_idr-registered_idr) STORED,status text GENERATED ALWAYS AS(CASE WHEN booked_idr=registered_idr THEN 'Reconciled' ELSE 'Unreconciled' END) STORED,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(entity_id,id),UNIQUE(entity_id,gl_reference),FOREIGN KEY(entity_id,event_id) REFERENCES irbiam.risk_event(entity_id,id));
CREATE TABLE irbiam.outbox(entity_id uuid REFERENCES irbiam.entity(id),id uuid DEFAULT gen_random_uuid(),event_key text NOT NULL,event_type text NOT NULL,payload jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),processed_at timestamptz,PRIMARY KEY(entity_id,id),UNIQUE(entity_id,event_key));
CREATE TABLE irbiam.methodology_version(entity_id uuid REFERENCES irbiam.entity(id),id uuid DEFAULT gen_random_uuid(),version text NOT NULL,parameters jsonb NOT NULL,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED','RETIRED')),maker_id uuid NOT NULL,checker_id uuid,CHECK(checker_id IS NULL OR maker_id<>checker_id),CHECK(status<>'APPROVED' OR checker_id IS NOT NULL),PRIMARY KEY(entity_id,id),UNIQUE(entity_id,version));
CREATE INDEX event_risk_date ON irbiam.risk_event(entity_id,risk_id,occurred_at);
CREATE INDEX pending_outbox ON irbiam.outbox(entity_id,created_at) WHERE processed_at IS NULL;
ALTER TABLE irbiam.entity ENABLE ROW LEVEL SECURITY;
ALTER TABLE irbiam.entity FORCE ROW LEVEL SECURITY;
CREATE POLICY entity_scope ON irbiam.entity USING(id=nullif(current_setting('irbiam.entity_id',true),'')::uuid) WITH CHECK(id=nullif(current_setting('irbiam.entity_id',true),'')::uuid);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['organization_unit','auditable_unit','risk','control','risk_event','gl_reconciliation','outbox','methodology_version'] LOOP
  EXECUTE format('ALTER TABLE irbiam.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE irbiam.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY entity_scope ON irbiam.%I USING (entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid) WITH CHECK(entity_id=nullif(current_setting(''irbiam.entity_id'',true),'''')::uuid)',t);
 END LOOP;
END $$;
CREATE FUNCTION irbiam.enqueue_gl_exception() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
DECLARE registered numeric;
BEGIN
 SELECT gross_idr INTO STRICT registered FROM irbiam.risk_event WHERE entity_id=NEW.entity_id AND id=NEW.event_id AND event_type='LOSS' FOR SHARE;
 IF NEW.registered_idr<>registered THEN RAISE EXCEPTION 'registered loss does not match event'; END IF;
 IF NEW.booked_idr<>NEW.registered_idr THEN
 INSERT INTO irbiam.outbox(entity_id,event_key,event_type,payload) VALUES(NEW.entity_id,'gl:'||NEW.id,'GL_DISCREPANCY',jsonb_build_object('event_id',NEW.event_id,'reconciliation_id',NEW.id,'difference_idr',NEW.booked_idr-NEW.registered_idr));
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER gl_exception AFTER INSERT ON irbiam.gl_reconciliation FOR EACH ROW EXECUTE FUNCTION irbiam.enqueue_gl_exception();
COMMIT;
