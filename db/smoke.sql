-- Disposable database only. Test role is not a production role.
\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE irbiam_smoke NOLOGIN NOSUPERUSER NOBYPASSRLS;
GRANT USAGE ON SCHEMA irbiam TO irbiam_smoke;
GRANT SELECT,INSERT ON ALL TABLES IN SCHEMA irbiam TO irbiam_smoke;
-- FOR SHARE requires UPDATE privilege on at least one column.
GRANT UPDATE(code) ON irbiam.risk_event TO irbiam_smoke;
INSERT INTO irbiam.entity(id,code,name) VALUES('00000000-0000-4000-8000-000000000001','E1','Synthetic one'),('00000000-0000-4000-8000-000000000002','E2','Synthetic two');
SET LOCAL ROLE irbiam_smoke;
SELECT set_config('irbiam.entity_id','00000000-0000-4000-8000-000000000001',true);
DO $$ BEGIN IF (SELECT count(*) FROM irbiam.entity)<>1 THEN RAISE EXCEPTION 'tenant visibility failed'; END IF; END $$;
INSERT INTO irbiam.organization_unit VALUES('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','O1','Synthetic org');
INSERT INTO irbiam.auditable_unit VALUES('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004','AU1','Synthetic AU','00000000-0000-4000-8000-000000000003');
INSERT INTO irbiam.risk VALUES('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000005','R1','Synthetic risk','00000000-0000-4000-8000-000000000004');
INSERT INTO irbiam.risk_event VALUES('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000006','EV1','00000000-0000-4000-8000-000000000005','LOSS',now(),now(),100,0);
INSERT INTO irbiam.gl_reconciliation(entity_id,event_id,gl_reference,booked_idr,registered_idr) VALUES('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000006','GL1',99,100);
DO $$ BEGIN
 IF (SELECT count(*) FROM irbiam.outbox WHERE event_type='GL_DISCREPANCY')<>1 THEN RAISE EXCEPTION 'outbox alert missing'; END IF;
 IF (SELECT status FROM irbiam.gl_reconciliation WHERE gl_reference='GL1')<>'Unreconciled' THEN RAISE EXCEPTION 'GL status mismatch'; END IF;
 BEGIN
 INSERT INTO irbiam.organization_unit(entity_id,code,name) VALUES('00000000-0000-4000-8000-000000000002','DENIED','Denied');
 RAISE EXCEPTION 'cross-tenant insert unexpectedly succeeded';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
SELECT set_config('irbiam.entity_id','00000000-0000-4000-8000-000000000002',true);
DO $$ BEGIN IF (SELECT count(*) FROM irbiam.risk_event)<>0 THEN RAISE EXCEPTION 'cross-tenant read'; END IF;
 BEGIN
 INSERT INTO irbiam.auditable_unit(entity_id,code,name,org_id) VALUES('00000000-0000-4000-8000-000000000002','DENIED','Denied','00000000-0000-4000-8000-000000000003');
 RAISE EXCEPTION 'cross-tenant reference unexpectedly succeeded';
 EXCEPTION WHEN foreign_key_violation THEN NULL;
 END;
END $$;
SELECT set_config('irbiam.entity_id','',true);
DO $$ BEGIN IF (SELECT count(*) FROM irbiam.entity)<>0 THEN RAISE EXCEPTION 'missing context must fail closed'; END IF; END $$;
ROLLBACK;
