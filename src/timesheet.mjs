export function timeVariance(plannedMinutes,approvedMinutes){
 if(!Number.isSafeInteger(plannedMinutes)||plannedMinutes<0||!Number.isSafeInteger(approvedMinutes)||approvedMinutes<0)throw Error('invalid minutes');
 return {plannedMinutes,approvedMinutes,varianceMinutes:approvedMinutes-plannedMinutes,utilizationPct:plannedMinutes===0?null:approvedMinutes/plannedMinutes*100};
}
export async function timesheetRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log}){
 const m=path.match(/^\/api\/(timesheets|audit-performance)(?:\/([^/]+)\/(submit|approve))?$/);if(!m)return null;const [,kind,obj,action]=m;
 if(method==='GET'&&!obj){requireAction(a,'timesheet:read');return [200,await tx(a,async c=>{
 const own=a.role==='AUDITOR',params=own?[a.id]:[];
 if(kind==='timesheets')return (await c.query('SELECT * FROM irbiam.audit_timesheet '+(own?'WHERE auditor_id=$1 ':'')+'ORDER BY work_date DESC,id LIMIT 200',params)).rows;
 const rows=(await c.query("SELECT e.id,e.code,e.status,i.hours AS planned_hours,coalesce(t.approved_minutes,0)::int AS approved_minutes,coalesce(t.pending_minutes,0)::int AS pending_minutes FROM irbiam.engagement e JOIN irbiam.audit_plan_item i ON i.entity_id=e.entity_id AND i.plan_id=e.plan_id AND i.au_id=e.au_id LEFT JOIN LATERAL (SELECT sum(minutes) FILTER(WHERE status='APPROVED') approved_minutes,sum(minutes) FILTER(WHERE status<>'APPROVED') pending_minutes FROM irbiam.audit_timesheet WHERE entity_id=e.entity_id AND engagement_id=e.id) t ON true "+(own?'WHERE e.lead_id=$1 ':'')+'ORDER BY e.code LIMIT 200',params)).rows;
 return rows.map(r=>({...r,...timeVariance(Math.round(Number(r.planned_hours)*60),r.approved_minutes),basis:'APPROVED_MINUTES_ONLY'}));})];}
 if(kind!=='timesheets'||method!=='POST')return null;
 if(!obj){requireAction(a,'timesheet:create');const b=await body(req);if(typeof b.work_date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(b.work_date)||!Number.isFinite(Date.parse(b.work_date))||new Date(b.work_date).toISOString().slice(0,10)!==b.work_date||!Number.isInteger(b.minutes)||b.minutes<1||b.minutes>1440)throw fail(400,'invalid work date or minutes');
 return [201,await tx(a,async c=>{const r=(await c.query('INSERT INTO irbiam.audit_timesheet(entity_id,engagement_id,auditor_id,work_date,minutes,activity,description,evidence_ref) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[a.entity_id,id(b.engagement_id),a.id,b.work_date,b.minutes,str(b.activity,30),str(b.description,2000),str(b.evidence_ref,300)])).rows[0];await log(c,a,'TIMESHEET_CREATED',r.id);return r;})];}
 if(action==='submit'||action==='approve'){requireAction(a,'timesheet:'+action);return [200,await tx(a,async c=>{const sql=action==='submit'?"UPDATE irbiam.audit_timesheet SET status='SUBMITTED' WHERE id=$1 AND auditor_id=$2 AND status='DRAFT' RETURNING *":"UPDATE irbiam.audit_timesheet SET status='APPROVED',checker_id=$2,approved_at=now() WHERE id=$1 AND auditor_id<>$2 AND status='SUBMITTED' RETURNING *";const r=(await c.query(sql,[id(obj),a.id])).rows[0];if(!r)throw fail(409,'invalid timesheet transition');await log(c,a,'TIMESHEET_'+action.toUpperCase(),r.id);return r;})];}
 return null;
}
