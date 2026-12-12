BEGIN;
-- The trusted server sets transaction-local actor identity from authenticated session.
CREATE FUNCTION irbiam.actor_id() RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$ SELECT nullif(current_setting('irbiam.actor_id',true),'')::uuid $$;
CREATE FUNCTION irbiam.actor_role() RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,irbiam_identity AS $$
 SELECT role FROM irbiam_identity.account WHERE id=irbiam.actor_id() AND entity_id=nullif(current_setting('irbiam.entity_id',true),'')::uuid AND active
$$;
CREATE POLICY special_case_read ON irbiam.special_case AS RESTRICTIVE FOR SELECT TO irbiam_app USING (
 irbiam.actor_role() IN ('CAE','BOARD_REVIEWER') OR (irbiam.actor_role()='AUDITOR' AND lead_id=irbiam.actor_id() AND status<>'DRAFT'));
CREATE POLICY special_case_insert ON irbiam.special_case AS RESTRICTIVE FOR INSERT TO irbiam_app WITH CHECK (
 irbiam.actor_role()='CAE' AND maker_id=irbiam.actor_id() AND status='DRAFT');
CREATE POLICY special_case_update ON irbiam.special_case AS RESTRICTIVE FOR UPDATE TO irbiam_app USING (
 (irbiam.actor_role()='BOARD_REVIEWER' AND status IN ('DRAFT','SUBMITTED')) OR (irbiam.actor_role()='AUDITOR' AND lead_id=irbiam.actor_id() AND status='AUTHORIZED'))
 WITH CHECK (
 (irbiam.actor_role()='BOARD_REVIEWER' AND ((status='AUTHORIZED' AND authorizer_id=irbiam.actor_id()) OR (status='CLOSED' AND closer_id=irbiam.actor_id()))) OR
 (irbiam.actor_role()='AUDITOR' AND lead_id=irbiam.actor_id() AND status='SUBMITTED'));
CREATE POLICY special_evidence_read ON irbiam.special_evidence AS RESTRICTIVE FOR SELECT TO irbiam_app USING (
 EXISTS(SELECT 1 FROM irbiam.special_case s WHERE s.entity_id=special_evidence.entity_id AND s.id=special_evidence.case_id));
CREATE POLICY special_evidence_insert ON irbiam.special_evidence AS RESTRICTIVE FOR INSERT TO irbiam_app WITH CHECK (
 irbiam.actor_role()='AUDITOR' AND collector_id=irbiam.actor_id() AND EXISTS(SELECT 1 FROM irbiam.special_case s WHERE s.entity_id=special_evidence.entity_id AND s.id=special_evidence.case_id AND s.status='AUTHORIZED' AND s.lead_id=irbiam.actor_id()));
CREATE POLICY special_log_read ON irbiam.activity_log AS RESTRICTIVE FOR SELECT TO irbiam_app USING (
 left(action,8)<>'SPECIAL_' OR EXISTS(SELECT 1 FROM irbiam.special_case s WHERE s.entity_id=activity_log.entity_id AND (s.id=activity_log.object_id OR EXISTS(SELECT 1 FROM irbiam.special_evidence e WHERE e.entity_id=s.entity_id AND e.case_id=s.id AND e.id=activity_log.object_id))));
COMMIT;
