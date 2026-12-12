// Fixed internal read-only rules; no arbitrary SQL or external actions.
export const ruleVersion='PILOT-MONITOR-1';
export function lossTotals(rows){
 let gross=0n,recovery=0n;for(const r of rows){const g=BigInt(r.gross_idr),v=BigInt(r.recovery_idr);if(g<0n||v<0n||v>g)throw Error('invalid loss record');gross+=g;recovery+=v;}
 return {gross_idr:String(gross),recovery_idr:String(recovery),net_idr:String(gross-recovery)};
}
export async function monitoringRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log}){
 const m=path.match(/^\/api\/(monitoring-runs|monitoring-exceptions|loss-analytics)(?:\/([^/]+)\/review)?$/);if(!m)return null;const [,kind,obj]=m;
 if(method==='GET'&&!obj){requireAction(a,'monitoring:read');return [200,await tx(a,async c=>{
 if(kind==='loss-analytics')return (await c.query("WITH recovery AS(SELECT entity_id,event_id,sum(amount_idr) total FROM irbiam.recovery WHERE status='APPROVED' GROUP BY entity_id,event_id) SELECT to_char(e.occurred_at AT TIME ZONE 'Asia/Jakarta','YYYY-MM') AS month,count(*)::int event_count,count(*) FILTER(WHERE e.event_type='LOSS')::int loss_count,count(*) FILTER(WHERE e.event_type='NEAR_MISS')::int near_miss_count,count(*) FILTER(WHERE e.event_type='NON_LOSS')::int non_loss_count,sum(e.gross_idr)::numeric gross_idr,sum(coalesce(r.total,0))::numeric recovery_idr,sum(e.gross_idr-coalesce(r.total,0))::numeric net_idr,sum(e.potential_idr)::numeric potential_idr FROM irbiam.risk_event e LEFT JOIN recovery r ON r.entity_id=e.entity_id AND r.event_id=e.id WHERE e.status='VALIDATED' GROUP BY 1 ORDER BY 1 DESC LIMIT 120")).rows;
 return (await c.query('SELECT * FROM irbiam.'+(kind==='monitoring-runs'?'monitoring_run':'monitoring_exception')+' ORDER BY '+(kind==='monitoring-runs'?'as_of DESC':'run_id,id')+' LIMIT 200')).rows;
 })];}
 if(method==='POST'&&kind==='monitoring-runs'&&!obj){requireAction(a,'monitoring:run');const b=await body(req),key=str(b.request_key,80);return [201,await tx(a,async c=>{
 await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,22))",[a.entity_id+':'+key]);
 const existing=(await c.query('SELECT * FROM irbiam.monitoring_run WHERE request_key=$1',[key])).rows[0];if(existing)return existing;
 const rows=(await c.query(`SELECT 'GL_DIFFERENCE' rule_code,id source_id,jsonb_build_object('difference_idr',difference_idr::text) detail FROM irbiam.gl_reconciliation WHERE status='Unreconciled'
 UNION ALL SELECT 'OVERDUE_FINDING',id,jsonb_build_object('due_date',due_date,'rating',rating) FROM irbiam.finding WHERE status IN ('OPEN','SUBMITTED') AND due_date<(now() AT TIME ZONE 'Asia/Jakarta')::date
 UNION ALL SELECT 'OVERDUE_ESCALATION',id,jsonb_build_object('due_at',due_at,'task_type',task_type) FROM irbiam.escalation_task WHERE status='OPEN' AND due_at<now()
 UNION ALL SELECT 'OPEN_REASSESSMENT',id,jsonb_build_object('signal_type',signal_type,'au_id',au_id) FROM irbiam.reassessment_signal WHERE status='OPEN'
 LIMIT 5001`)).rows;if(rows.length>5000)throw fail(409,'pilot scan limit exceeded; no partial run stored');
 const run=(await c.query('INSERT INTO irbiam.monitoring_run(entity_id,request_key,rule_version,requested_by,exception_count) VALUES($1,$2,$3,$4,$5) RETURNING *',[a.entity_id,key,ruleVersion,a.id,rows.length])).rows[0];
 for(const x of rows)await c.query('INSERT INTO irbiam.monitoring_exception(entity_id,run_id,rule_code,source_id,detail) VALUES($1,$2,$3,$4,$5)',[a.entity_id,run.id,x.rule_code,x.source_id,JSON.stringify(x.detail)]);
 await log(c,a,'MONITORING_RUN',run.id);return run;})];}
 if(method==='POST'&&kind==='monitoring-exceptions'&&obj){requireAction(a,'monitoring:review');const b=await body(req);return [200,await tx(a,async c=>{const r=(await c.query("UPDATE irbiam.monitoring_exception SET status='REVIEWED',reviewed_by=$2,reviewed_at=now(),review_note=$3 WHERE id=$1 AND status='OPEN' RETURNING *",[id(obj),a.id,str(b.review_note,2000)])).rows[0];if(!r)throw fail(409,'exception unavailable');await log(c,a,'MONITORING_REVIEWED',r.id);return r;})];}
 return null;
}
