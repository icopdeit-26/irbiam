export async function executionRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log}){
 const root=path.match(/^\/api\/(engagements|papers|findings|execution-actors)(?:\/([^/]+)\/([a-z]+))?$/);
 if(!root)return null;
 const [,kind,obj,action]=root;
 const run=fn=>tx(a,fn);
 const out=async(c,sql,args,code)=>{const r=(await c.query(sql,args)).rows[0];if(!r)throw fail(409,'unavailable or invalid transition');await log(c,a,code,r.id);return r;};
 if(method==='GET'&&!obj){
  if(kind==='findings'&&a.role==='AUDITEE'){requireAction(a,'finding:own');return [200,await run(async c=>(await c.query("SELECT id,code,condition_text,criteria,cause,consequence,corrective_action,rating,due_date,status,remediation_ref FROM irbiam.finding WHERE owner_id=$1 AND status<>'DRAFT' ORDER BY created_at DESC LIMIT 200",[a.id])).rows)];}
  requireAction(a,'execution:read');
  return [200,await run(async c=>{
   if(kind==='execution-actors'){if(a.role!=='CAE')throw fail(403,'permission denied');return (await c.query("SELECT id,username,role FROM irbiam_identity.account WHERE entity_id=$1 AND active AND role IN ('AUDITOR','AUDITEE') ORDER BY username",[a.entity_id])).rows;}
   const table={engagements:'engagement',papers:'working_paper',findings:'finding'}[kind];
   if(a.role==='AUDITOR'){const filter=kind==='engagements'?'lead_id=$1':'engagement_id IN (SELECT id FROM irbiam.engagement WHERE lead_id=$1)';return (await c.query('SELECT * FROM irbiam.'+table+' WHERE '+filter+' ORDER BY created_at DESC LIMIT 200',[a.id])).rows;}
   return (await c.query('SELECT * FROM irbiam.'+table+' ORDER BY created_at DESC LIMIT 200')).rows;
  })];
 }
 if(method!=='POST')return null;
 if(!obj){
  const b=await body(req);
  if(kind==='engagements'){requireAction(a,'engagement:create');return [201,await run(c=>out(c,'INSERT INTO irbiam.engagement(entity_id,plan_id,au_id,code,objective,scope,lead_id,auditee_id,maker_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',[a.entity_id,id(b.plan_id),id(b.au_id),str(b.code,64),str(b.objective,2000),str(b.scope,2000),id(b.lead_id),id(b.auditee_id),a.id],'ENGAGEMENT_CREATED'))];}
  if(kind==='papers'){requireAction(a,'paper:create');return [201,await run(c=>out(c,'INSERT INTO irbiam.working_paper(entity_id,engagement_id,code,procedure_text,evidence_ref,conclusion,maker_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',[a.entity_id,id(b.engagement_id),str(b.code,64),str(b.procedure_text,2000),str(b.evidence_ref,300),str(b.conclusion,2000),a.id],'PAPER_CREATED'))];}
  if(kind==='findings'){requireAction(a,'finding:create');if(!/^\d{4}-\d{2}-\d{2}$/.test(b.due_date||''))throw fail(400,'due date required');return [201,await run(c=>out(c,'INSERT INTO irbiam.finding(entity_id,engagement_id,paper_id,code,condition_text,criteria,cause,consequence,corrective_action,rating,due_date,maker_id,owner_id) SELECT $1,e.id,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,e.auditee_id FROM irbiam.engagement e WHERE e.id=$2 AND e.lead_id=$12 RETURNING *',[a.entity_id,id(b.engagement_id),id(b.paper_id),str(b.code,64),str(b.condition_text,2000),str(b.criteria,2000),str(b.cause,2000),str(b.consequence,2000),str(b.corrective_action,2000),str(b.rating,20),b.due_date,a.id],'FINDING_CREATED'))];}
 }
 const key=kind+':'+action;
 const specs={
  'papers:submit':['paper:submit',"UPDATE irbiam.working_paper SET status='SUBMITTED' WHERE id=$1 AND maker_id=$2 AND status='DRAFT' RETURNING *",'PAPER_SUBMITTED'],
  'papers:approve':['paper:approve',"UPDATE irbiam.working_paper SET status='APPROVED',checker_id=$2,approved_at=now() WHERE id=$1 AND maker_id<>$2 AND status='SUBMITTED' RETURNING *",'PAPER_APPROVED'],
  'findings:approve':['finding:approve',"UPDATE irbiam.finding SET status='OPEN',reviewer_id=$2 WHERE id=$1 AND maker_id<>$2 AND status='DRAFT' RETURNING *",'FINDING_APPROVED'],
  'findings:close':['finding:close',"UPDATE irbiam.finding SET status='CLOSED',validator_id=$2,closed_at=now() WHERE id=$1 AND owner_id<>$2 AND status='SUBMITTED' RETURNING *",'FINDING_CLOSED'],
  'engagements:close':['engagement:close',"UPDATE irbiam.engagement SET status='CLOSED',closed_at=now() WHERE id=$1 AND maker_id=$2 AND status='REPORTED' RETURNING *",'ENGAGEMENT_CLOSED']
 };
 if(Object.hasOwn(specs,key)){const [perm,sql,event]=specs[key];requireAction(a,perm);return [200,await run(c=>out(c,sql,[id(obj),a.id],event))];}
 if(key==='engagements:report'){requireAction(a,'engagement:report');const b=await body(req);return [200,await run(c=>out(c,"UPDATE irbiam.engagement SET status='REPORTED',report_ref=$3,reported_at=now() WHERE id=$1 AND maker_id=$2 AND status='OPEN' RETURNING *",[id(obj),a.id,str(b.report_ref,300)],'ENGAGEMENT_REPORTED'))];}
 if(key==='findings:remediate'){requireAction(a,'finding:remediate');const b=await body(req);return [200,await run(c=>out(c,"UPDATE irbiam.finding SET status='SUBMITTED',remediation_ref=$3,submitted_at=now() WHERE id=$1 AND owner_id=$2 AND status='OPEN' RETURNING *",[id(obj),a.id,str(b.remediation_ref,300)],'REMEDIATION_SUBMITTED'))];}
 return null;
}
