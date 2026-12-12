BEGIN;
CREATE FUNCTION irbiam.priority_protected(category text) RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $ SELECT coalesce(lower(category) IN ('4','high','critical'),true) OR lower(category) NOT IN ('1','2','3','low','medium','medium-high','medium high') AND lower(category) NOT IN ('4','high','critical') $;
CREATE OR REPLACE FUNCTION irbiam.change_route(e uuid,old_id uuid,new_id uuid) RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,irbiam AS $$
 SELECT CASE WHEN p.planned_hours=0 OR p.available_hours=0 OR abs(n.planned_hours-p.planned_hours)*10>p.planned_hours OR abs(n.available_hours-p.available_hours)*10>p.available_hours OR EXISTS(
 SELECT 1 FROM irbiam.audit_plan_item o JOIN irbiam.assessment a ON a.entity_id=o.entity_id AND a.id=o.assessment_id
 LEFT JOIN irbiam.audit_plan_item x ON x.entity_id=o.entity_id AND x.plan_id=n.id AND x.au_id=o.au_id
 WHERE o.entity_id=e AND o.plan_id=p.id AND o.disposition='Planned' AND (o.mandatory OR irbiam.priority_protected(a.results->>'category')) AND (x.disposition IS DISTINCT FROM 'Planned' OR x.hours<o.hours)
 ) OR EXISTS(
 SELECT 1 FROM irbiam.audit_plan_item x JOIN irbiam.assessment a ON a.entity_id=x.entity_id AND a.id=x.assessment_id
 WHERE x.entity_id=e AND x.plan_id=n.id AND (x.mandatory OR irbiam.priority_protected(a.results->>'category')) AND x.disposition<>'Planned'
 ) THEN 'COMMITTEE_BOARD' ELSE 'CAE' END
 FROM irbiam.audit_plan p JOIN irbiam.audit_plan n ON n.entity_id=p.entity_id WHERE p.entity_id=e AND p.id=old_id AND n.id=new_id
$$;
CREATE INDEX risk_event_entity_recent ON irbiam.risk_event(entity_id,occurred_at DESC,id);
CREATE INDEX engagement_entity_plan_status ON irbiam.engagement(entity_id,plan_id,status);
CREATE INDEX finding_entity_engagement_status ON irbiam.finding(entity_id,engagement_id,status);
CREATE INDEX finding_entity_owner_status ON irbiam.finding(entity_id,owner_id,status);
CREATE INDEX activity_log_entity_recent ON irbiam.activity_log(entity_id,created_at DESC,id);
COMMIT;
