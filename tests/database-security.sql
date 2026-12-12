\set ON_ERROR_STOP on
DO $$ DECLARE bad text; BEGIN
 SELECT string_agg(c.relname,',') INTO bad FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='irbiam' AND c.relkind='r' AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR NOT EXISTS(SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid));
 IF bad IS NOT NULL THEN RAISE EXCEPTION 'RLS catalog gap: %',bad; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('irbiam_app','irbiam_ci') AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)) THEN RAISE EXCEPTION 'unsafe runtime role'; END IF;
 SELECT string_agg(c.relname,',') INTO bad FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='irbiam' AND c.relkind='r' AND (has_table_privilege('irbiam_ci',c.oid,'DELETE') OR has_table_privilege('irbiam_ci',c.oid,'TRUNCATE') OR pg_has_role('irbiam_ci',c.relowner,'MEMBER'));
 IF bad IS NOT NULL THEN RAISE EXCEPTION 'destructive runtime privileges: %',bad; END IF;
 IF EXISTS(SELECT 1 FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='irbiam' AND NOT c.convalidated AND c.conname<>'canonical_uat_id') THEN RAISE EXCEPTION 'unvalidated constraint'; END IF;
END $$;
SELECT count(*) AS protected_business_tables FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='irbiam' AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity;
BEGIN;
SET LOCAL ROLE irbiam_ci;
SELECT set_config('irbiam.entity_id','',true);
DO $$ DECLARE t record; n bigint; BEGIN
 FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='irbiam' LOOP
 EXECUTE format('SELECT count(*) FROM irbiam.%I',t.tablename) INTO n;
 IF n<>0 THEN RAISE EXCEPTION 'missing entity context leaks %',t.tablename; END IF;
 END LOOP;
END $$;
ROLLBACK;

DO $$ BEGIN
 IF has_column_privilege('irbiam_ci','irbiam_identity.account','password_hash','SELECT') OR has_column_privilege('irbiam_ci','irbiam_identity.account','mfa_secret_encrypted','SELECT') OR has_column_privilege('irbiam_ci','irbiam_identity.account','mfa_last_step','UPDATE') OR has_table_privilege('irbiam_ci','irbiam_identity.session','SELECT,INSERT,DELETE') THEN RAISE EXCEPTION 'business role can access credentials/session'; END IF;
 IF has_table_privilege('irbiam_auth_ci','irbiam.risk_event','SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('irbiam_auth_ci','irbiam.audit_plan','SELECT,INSERT,UPDATE,DELETE') OR pg_has_role('irbiam_auth_ci','irbiam_app','MEMBER') OR pg_has_role('irbiam_ci','irbiam_auth','MEMBER') THEN RAISE EXCEPTION 'auth role can access business data'; END IF;
 IF NOT has_column_privilege('irbiam_auth_ci','irbiam_identity.account','password_hash','SELECT') OR NOT has_column_privilege('irbiam_ci','irbiam_identity.account','role','SELECT') THEN RAISE EXCEPTION 'required role grants missing'; END IF;
END $$;

DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='irbiam_identity' AND c.relname='account' AND c.relrowsecurity AND c.relforcerowsecurity) THEN RAISE EXCEPTION 'account RLS missing'; END IF;
 IF has_table_privilege('irbiam_ci','irbiam_identity.session_audit','SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('irbiam_auth_ci','irbiam_identity.session_audit','SELECT,UPDATE,DELETE') THEN RAISE EXCEPTION 'session audit privileges excessive'; END IF;
END $$;
BEGIN;
SET LOCAL ROLE irbiam_ci;
SELECT set_config('irbiam.entity_id','',true);
DO $$ BEGIN IF EXISTS(SELECT id FROM irbiam_identity.account) THEN RAISE EXCEPTION 'unscoped account metadata leak'; END IF; END $$;
SELECT set_config('irbiam.entity_id','10000000-0000-4000-8000-000000000001',true);
DO $$ BEGIN IF EXISTS(SELECT id FROM irbiam_identity.account WHERE entity_id<>'10000000-0000-4000-8000-000000000001') OR NOT EXISTS(SELECT id FROM irbiam_identity.account) THEN RAISE EXCEPTION 'account metadata tenant scope failed'; END IF; END $$;
ROLLBACK;

DO $$ BEGIN
 IF NOT irbiam.priority_protected('4') OR NOT irbiam.priority_protected('High') OR NOT irbiam.priority_protected('Critical') OR NOT irbiam.priority_protected(NULL) OR NOT irbiam.priority_protected('UNKNOWN') OR irbiam.priority_protected('3') OR irbiam.priority_protected('2') OR irbiam.priority_protected('1') THEN RAISE EXCEPTION 'priority classification mismatch'; END IF;
END $$;

DO $$ BEGIN
 IF (SELECT count(*) FROM pg_policy WHERE polname IN ('special_case_read','special_case_insert','special_case_update','special_evidence_read','special_evidence_insert','special_log_read') AND NOT polpermissive)<>6 THEN RAISE EXCEPTION 'special audit restrictive policy missing'; END IF;
END $$;
BEGIN;
SET LOCAL ROLE irbiam_ci;
SELECT set_config('irbiam.entity_id','10000000-0000-4000-8000-000000000001',true),set_config('irbiam.actor_id','',true);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM irbiam.special_case) OR EXISTS(SELECT 1 FROM irbiam.special_evidence) OR EXISTS(SELECT 1 FROM irbiam.activity_log WHERE left(action,8)='SPECIAL_') THEN RAISE EXCEPTION 'missing actor leaks special metadata'; END IF;
END $$;
ROLLBACK;
