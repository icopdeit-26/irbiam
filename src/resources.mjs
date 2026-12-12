// Candidate skill matching; missing requirement coverage never means qualified.
export function competencyMatch(requirements,skills){
 const gaps=requirements.map(r=>{const s=skills.find(x=>x.skill_code===r.skill_code);return {skill_code:r.skill_code,required:r.min_proficiency,available:s?.proficiency??null,gap:s?Math.max(0,r.min_proficiency-s.proficiency):null};});
 return {status:requirements.length===0?'UNASSESSED':gaps.some(x=>x.available===null||x.gap>0)?'GAP':'MATCH',gaps};
}
export async function resourceRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log}){
 const m=path.match(/^\/api\/(strategic-links|competencies|skill-requirements|resource-budgets|resource-actors|competency-match)(?:\/([^/]+)\/approve)?$/);if(!m)return null;const [,kind,obj]=m;
 const tables={'strategic-links':'strategic_risk_link',competencies:'auditor_competency','skill-requirements':'au_skill_requirement','resource-budgets':'resource_budget'};
 const int=(v)=>{if(!Number.isInteger(v)||v<1||v>5)throw fail(400,'rating 1–5 required');return v;};
 const date=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)throw fail(400,'invalid date');return v;};
 const money=v=>{if(typeof v!=='string'||!/^\d{1,18}$/.test(v))throw fail(400,'integer IDR string required');return v;};
 const hours=v=>{if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>1e9||Math.abs(v*100-Math.round(v*100))>1e-6)throw fail(400,'invalid hours');return v;};
 const skill=v=>str(v,64).toUpperCase();
 const save=async(c,sql,args,event)=>{const r=(await c.query(sql,args)).rows[0];if(!r)throw fail(409,'invalid resource transition');await log(c,a,event,r.id);return r;};
 if(method==='GET'&&!obj){requireAction(a,'resource:read');return [200,await tx(a,async c=>{
 if(kind==='resource-actors')return (await c.query("SELECT id,username FROM irbiam_identity.account WHERE entity_id=$1 AND active AND role='AUDITOR' ORDER BY username",[a.entity_id])).rows;
 if(kind==='competency-match'){const aus=(await c.query('SELECT id,code FROM irbiam.auditable_unit ORDER BY code')).rows,actors=(await c.query("SELECT id,username FROM irbiam_identity.account WHERE entity_id=$1 AND active AND role='AUDITOR'",[a.entity_id])).rows,reqs=(await c.query("SELECT * FROM irbiam.au_skill_requirement WHERE status='APPROVED'")).rows,skills=(await c.query("SELECT * FROM (SELECT DISTINCT ON(auditor_id,skill_code) * FROM irbiam.auditor_competency WHERE status='APPROVED' AND assessed_on<=(now() AT TIME ZONE 'Asia/Jakarta')::date ORDER BY auditor_id,skill_code,assessed_on DESC,id DESC) latest WHERE valid_until>=(now() AT TIME ZONE 'Asia/Jakarta')::date")).rows;
 if(aus.length*actors.length>20000)throw fail(409,'matrix exceeds pilot limit');
 return aus.flatMap(u=>actors.map(actor=>({au_id:u.id,au_code:u.code,auditor_id:actor.id,auditor:actor.username,...competencyMatch(reqs.filter(r=>r.au_id===u.id),skills.filter(s=>s.auditor_id===actor.id))})));}
 return (await c.query('SELECT * FROM irbiam.'+tables[kind]+' ORDER BY created_at DESC LIMIT 200')).rows;})];}
 if(!Object.hasOwn(tables,kind))return null;
 if(method==='POST'&&!obj){requireAction(a,kind==='resource-budgets'?'budget:create':'resource:create');const b=await body(req);let columns,args;
 if(kind==='strategic-links'){columns='objective_id,risk_id,significance,rationale,evidence_ref';args=[id(b.objective_id),id(b.risk_id),int(b.significance),str(b.rationale,2000),str(b.evidence_ref,300)];}
 if(kind==='competencies'){columns='auditor_id,skill_code,proficiency,assessed_on,valid_until,evidence_ref';args=[id(b.auditor_id),skill(b.skill_code),int(b.proficiency),date(b.assessed_on),date(b.valid_until),str(b.evidence_ref,300)];}
 if(kind==='skill-requirements'){columns='au_id,skill_code,min_proficiency,evidence_ref';args=[id(b.au_id),skill(b.skill_code),int(b.min_proficiency),str(b.evidence_ref,300)];}
 if(kind==='resource-budgets'){columns='plan_id,internal_hours,external_hours,internal_rate_idr,external_rate_idr,travel_idr,other_idr,budget_limit_idr,evidence_ref';args=[id(b.plan_id),hours(b.internal_hours),hours(b.external_hours),...['internal_rate_idr','external_rate_idr','travel_idr','other_idr','budget_limit_idr'].map(k=>money(b[k])),str(b.evidence_ref,300)];}
 args=[a.entity_id,...args,a.id];return [201,await tx(a,c=>save(c,'INSERT INTO irbiam.'+tables[kind]+'(entity_id,'+columns+',maker_id) VALUES('+args.map((_,i)=>'$'+(i+1)).join(',')+') RETURNING *',args,'RESOURCE_CREATED'))];}
 if(method==='POST'&&obj){requireAction(a,kind==='resource-budgets'?'budget:approve':'resource:approve');return [200,await tx(a,c=>save(c,"UPDATE irbiam."+tables[kind]+" SET status='APPROVED',checker_id=$2,approved_at=now() WHERE id=$1 AND maker_id<>$2 AND status='DRAFT' RETURNING *",[id(obj),a.id],'RESOURCE_APPROVED'))];}
 return null;
}
