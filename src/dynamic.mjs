export async function dynamicRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log}){
 if(path==='/api/changes'&&method==='GET'){if(a.role==='AUDIT_COMMITTEE')requireAction(a,'change:read');else requireAction(a,'read');return [200,await tx(a,async c=>(await c.query('SELECT * FROM irbiam.plan_change ORDER BY created_at DESC LIMIT 200')).rows)];}
 if(path==='/api/changes'&&method==='POST'){requireAction(a,'change:create');const b=await body(req);return [201,await tx(a,async c=>{
  const oldId=id(b.old_plan_id),newId=id(b.new_plan_id);
  const ps=(await c.query('SELECT * FROM irbiam.audit_plan WHERE id IN ($1,$2)',[oldId,newId])).rows;
  const old=ps.find(p=>p.id===oldId),next=ps.find(p=>p.id===newId);
  if(!old||!next||old.status!=='APPROVED'||next.status!=='DRAFT')throw fail(409,'approved baseline and draft successor required');
  const impacted=(await c.query("SELECT coalesce(o.au_id,n.au_id) AS au_id,o.disposition AS old_disposition,n.disposition AS new_disposition,o.hours AS old_hours,n.hours AS new_hours,oa.results->>'category' AS old_category,na.results->>'category' AS new_category FROM (SELECT * FROM irbiam.audit_plan_item WHERE plan_id=$1) o FULL JOIN (SELECT * FROM irbiam.audit_plan_item WHERE plan_id=$2) n ON o.entity_id=n.entity_id AND o.au_id=n.au_id LEFT JOIN irbiam.assessment oa ON oa.entity_id=o.entity_id AND oa.id=o.assessment_id LEFT JOIN irbiam.assessment na ON na.entity_id=n.entity_id AND na.id=n.assessment_id WHERE o.disposition IS DISTINCT FROM n.disposition OR o.hours IS DISTINCT FROM n.hours OR oa.results IS DISTINCT FROM na.results",[oldId,newId])).rows;
  const impact={old_planned_hours:old.planned_hours,new_planned_hours:next.planned_hours,old_available_hours:old.available_hours,new_available_hours:next.available_hours,approval_blocked:next.approval_blocked,affected_units:impacted};
  const r=(await c.query('INSERT INTO irbiam.plan_change(entity_id,old_plan_id,new_plan_id,trigger_type,rationale,evidence_ref,impact,maker_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[a.entity_id,oldId,newId,str(b.trigger_type,40),str(b.rationale,2000),str(b.evidence_ref,300),JSON.stringify(impact),a.id])).rows[0];await log(c,a,'PLAN_CHANGE_CREATED',r.id);return r;})];}
 const endorsement=path.match(/^\/api\/changes\/([^/]+)\/endorse$/);
 if(endorsement&&method==='POST'){requireAction(a,'change:endorse');return [200,await tx(a,async c=>{
 const r=(await c.query("UPDATE irbiam.plan_change SET committee_id=$1,committee_at=now() WHERE id=$2 AND status='DRAFT' AND committee_id IS NULL AND maker_id<>$1 RETURNING *",[a.id,id(endorsement[1])])).rows[0];if(!r)throw fail(409,'change not eligible for endorsement');await log(c,a,'PLAN_CHANGE_ENDORSED',r.id);return r;})];}
 const m=path.match(/^\/api\/changes\/([^/]+)\/approve$/);
 if(m&&method==='POST'){requireAction(a,'change:approve');return [200,await tx(a,async c=>{
  const r=(await c.query("UPDATE irbiam.plan_change SET status='APPROVED',checker_id=$1,approved_at=now() WHERE entity_id=$2 AND id=$3 AND status='DRAFT' AND maker_id<>$1 RETURNING *",[a.id,a.entity_id,id(m[1])])).rows[0];if(!r)throw fail(409,'change not eligible');
  const p=(await c.query("UPDATE irbiam.audit_plan SET status='APPROVED',checker_id=$1,approved_at=now() WHERE entity_id=$2 AND id=$3 AND status='DRAFT' AND NOT approval_blocked AND maker_id<>$1 RETURNING *",[a.id,a.entity_id,r.new_plan_id])).rows[0];if(!p)throw fail(409,'successor not eligible');
  await log(c,a,'PLAN_CHANGE_APPROVED',r.id);await log(c,a,'PLAN_APPROVED',p.id);return {...r,plan:p};})];}
 return null;
}
