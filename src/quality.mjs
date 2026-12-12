// User-supplied standard references; does not assert official GIAS coverage or conformance.
export function qualitySummary(rows){const approved=rows.filter(r=>r.status==='APPROVED'),applicable=approved.filter(r=>r.applicability==='APPLICABLE');return {registered:rows.length,approved:approved.length,draft:rows.length-approved.length,notApplicable:approved.length-applicable.length,conforms:applicable.filter(r=>r.conclusion==='CONFORMS').length,gaps:applicable.filter(r=>['PARTIAL','DOES_NOT_CONFORM'].includes(r.conclusion)).length,certified:false};}
export async function qualityRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log}){
 const m=path.match(/^\/api\/(gias-reviews|quality-actions|implementation-roadmap|quality-actors|quality-summary)(?:\/([^/]+)\/(approve|submit|close))?$/);if(!m)return null;const [,kind,obj,action]=m;
 const tables={'gias-reviews':'gias_review','quality-actions':'quality_action','implementation-roadmap':'implementation_milestone'};
 const date=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)throw fail(400,'invalid date');return v;};
 const save=async(c,sql,args,event)=>{const r=(await c.query(sql,args)).rows[0];if(!r)throw fail(409,'invalid transition');await log(c,a,event,r.id);return r;};
 if(method==='GET'&&!obj){requireAction(a,'quality:read');return [200,await tx(a,async c=>{
 if(kind==='quality-actors')return (await c.query("SELECT id,username,role FROM irbiam_identity.account WHERE entity_id=$1 AND active AND role IN ('AUDITOR','QA_REVIEWER') ORDER BY username",[a.entity_id])).rows;
 if(kind==='quality-summary'){const r=(await c.query('SELECT * FROM irbiam.gias_review')).rows;return Object.entries(Object.groupBy(r,x=>x.period_year)).map(([year,rows])=>({year:Number(year),...qualitySummary(rows)}));}
 const filter=a.role==='AUDITOR'?(kind==='gias-reviews'?'WHERE maker_id=$1 ':'WHERE owner_id=$1 '):'';
 const rows=(await c.query('SELECT * FROM irbiam.'+tables[kind]+' '+filter+'ORDER BY created_at DESC LIMIT 200',filter?[a.id]:[])).rows;return rows;})];}
 if(!Object.hasOwn(tables,kind))return null;
 if(method==='POST'&&!obj){requireAction(a,'quality:create');const b=await body(req);let columns,args;
 if(kind==='gias-reviews'){if(!Number.isInteger(b.period_year)||b.period_year<2000||b.period_year>2200)throw fail(400,'invalid year');columns='standard_ref,period_year,applicability,conclusion,rationale,evidence_ref';args=[str(b.standard_ref,80),b.period_year,str(b.applicability,30),str(b.conclusion,30),str(b.rationale,2000),str(b.evidence_ref,300)];}
 if(kind==='quality-actions'){columns='review_id,code,action_text,due_date,owner_id';args=[id(b.review_id),str(b.code,64),str(b.action_text,2000),date(b.due_date),id(b.owner_id)];}
 if(kind==='implementation-roadmap'){columns='release_ref,code,title,deliverable,target_date,owner_id';args=[str(b.release_ref,80),str(b.code,64),str(b.title),str(b.deliverable,2000),date(b.target_date),id(b.owner_id)];}
 args=[a.entity_id,...args,a.id];return [201,await tx(a,c=>save(c,'INSERT INTO irbiam.'+tables[kind]+'(entity_id,'+columns+',maker_id) VALUES('+args.map((_,i)=>'$'+(i+1)).join(',')+') RETURNING *',args,'QUALITY_CREATED'))];}
 if(method==='POST'&&obj&&kind==='gias-reviews'&&action==='approve'){requireAction(a,'quality:approve');return [200,await tx(a,c=>save(c,"UPDATE irbiam.gias_review SET status='APPROVED',checker_id=$2,approved_at=now() WHERE id=$1 AND maker_id<>$2 AND status='DRAFT' RETURNING *",[id(obj),a.id],'GIAS_REVIEW_APPROVED'))];}
 if(method==='POST'&&obj&&kind!=='gias-reviews'&&action==='submit'){requireAction(a,'quality:submit');const b=await body(req);return [200,await tx(a,c=>save(c,"UPDATE irbiam."+tables[kind]+" SET status='SUBMITTED',completion_ref=$3 WHERE id=$1 AND owner_id=$2 AND status='OPEN' RETURNING *",[id(obj),a.id,str(b.completion_ref,300)],'QUALITY_SUBMITTED'))];}
 if(method==='POST'&&obj&&kind!=='gias-reviews'&&action==='close'){requireAction(a,'quality:approve');return [200,await tx(a,c=>save(c,"UPDATE irbiam."+tables[kind]+" SET status='CLOSED',checker_id=$2,closed_at=now() WHERE id=$1 AND owner_id<>$2 AND maker_id<>$2 AND status='SUBMITTED' RETURNING *",[id(obj),a.id],'QUALITY_CLOSED'))];}
 return null;
}
