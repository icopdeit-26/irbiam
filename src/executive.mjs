// Executive aggregates: one PostgreSQL statement gives a consistent read snapshot.
// RBAP and engagement metrics are current approved plan for selected year, loss metrics are entity lifetime.
export async function executiveSnapshot(c,year){
 const sql=`WITH current_plan AS (
 SELECT p.* FROM irbiam.audit_plan p WHERE p.plan_year=$1 AND p.status='APPROVED' AND NOT EXISTS(
 SELECT 1 FROM irbiam.plan_change x WHERE x.entity_id=p.entity_id AND x.old_plan_id=p.id AND x.status='APPROVED') ORDER BY p.version DESC LIMIT 1
 ), items AS (SELECT i.* FROM irbiam.audit_plan_item i JOIN current_plan p ON i.entity_id=p.entity_id AND i.plan_id=p.id),
 engagements AS (SELECT g.* FROM irbiam.engagement g JOIN current_plan p ON g.entity_id=p.entity_id AND g.plan_id=p.id),
 findings AS (SELECT f.* FROM irbiam.finding f JOIN engagements g ON f.entity_id=g.entity_id AND f.engagement_id=g.id),
 gross AS (SELECT coalesce(sum(gross_idr),0) amount FROM irbiam.risk_event WHERE status='VALIDATED' AND event_type='LOSS'),
 recovered AS (SELECT coalesce(sum(amount_idr),0) amount FROM irbiam.recovery WHERE status='APPROVED')
 SELECT jsonb_build_object(
 'year',$1::integer,'as_of',statement_timestamp(),'entity_lifetime_loss',jsonb_build_object(
 'gross_idr',(SELECT amount::text FROM gross),'recovery_idr',(SELECT amount::text FROM recovered),'net_idr',((SELECT amount FROM gross)-(SELECT amount FROM recovered))::text,
 'validated_events',(SELECT count(*) FROM irbiam.risk_event WHERE status='VALIDATED'),
 'pending_events',(SELECT count(*) FROM irbiam.risk_event WHERE status='DRAFT'),
 'gl_exceptions',(SELECT count(*) FROM irbiam.gl_reconciliation WHERE status='Unreconciled')),
 'universe',jsonb_build_object('units',(SELECT count(*) FROM irbiam.auditable_unit),'risks',(SELECT count(*) FROM irbiam.risk),'controls',(SELECT count(*) FROM irbiam.control)),
 'plan',(SELECT jsonb_build_object('id',p.id,'version',p.version,'available_hours',p.available_hours::text,'planned_hours',p.planned_hours::text,'mandatory_hours',p.mandatory_hours::text,
 'items',(SELECT count(*) FROM items),'planned',(SELECT count(*) FROM items WHERE disposition='Planned'),'deferred',(SELECT count(*) FROM items WHERE disposition='Deferred – Resource Gap'),'not_due',(SELECT count(*) FROM items WHERE disposition='Not Due'),
 'mandatory',(SELECT count(*) FROM items WHERE mandatory),'mandatory_planned',(SELECT count(*) FROM items WHERE mandatory AND disposition='Planned'),
 'budget',(SELECT jsonb_build_object('estimated_idr',b.estimated_idr::text,'limit_idr',b.budget_limit_idr::text,'status',b.status) FROM irbiam.resource_budget b WHERE b.entity_id=p.entity_id AND b.plan_id=p.id),
 'risk_categories',(SELECT coalesce(jsonb_object_agg(category,n),'{}'::jsonb) FROM (SELECT coalesce(a.results->>'category','UNKNOWN') category,count(*) n FROM items i JOIN irbiam.assessment a ON a.entity_id=i.entity_id AND a.id=i.assessment_id GROUP BY 1) s)
 ) FROM current_plan p),
 'engagements',jsonb_build_object('open',(SELECT count(*) FROM engagements WHERE status='OPEN'),'reported',(SELECT count(*) FROM engagements WHERE status='REPORTED'),'closed',(SELECT count(*) FROM engagements WHERE status='CLOSED'),'competency_match',(SELECT count(*) FROM engagements WHERE competency_snapshot->>'status'='MATCH')),
 'findings',jsonb_build_object('draft',(SELECT count(*) FROM findings WHERE status='DRAFT'),'open',(SELECT count(*) FROM findings WHERE status='OPEN'),'submitted',(SELECT count(*) FROM findings WHERE status='SUBMITTED'),'closed',(SELECT count(*) FROM findings WHERE status='CLOSED'),'overdue',(SELECT count(*) FROM findings WHERE status IN ('OPEN','SUBMITTED') AND due_date<(statement_timestamp() AT TIME ZONE 'Asia/Jakarta')::date)),
 'approved_minutes',(SELECT coalesce(sum(t.minutes),0)::text FROM irbiam.audit_timesheet t JOIN engagements g ON t.entity_id=g.entity_id AND t.engagement_id=g.id WHERE t.status='APPROVED')
 ) AS snapshot`;
 return (await c.query(sql,[year])).rows[0].snapshot;
}
export async function executiveRoute({method,path,a,tx,fail,requireAction}){
 const m=path.match(/^\/api\/executive-dashboard\/(\d{4})$/);if(!m||method!=='GET')return null;
 requireAction(a,'executive:read');const year=Number(m[1]);if(year<2000||year>2200)throw fail(400,'invalid reporting year');
 return [200,await tx(a,c=>executiveSnapshot(c,year))];
}
