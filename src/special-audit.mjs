export async function specialAuditRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log}){
 const m=path.match(/^\/api\/(special-cases|special-evidence)(?:\/([^/]+)\/(authorize|submit|close))?$/);if(!m)return null;const [,kind,obj,act]=m;
 const save=async(c,sql,args,event)=>{const r=(await c.query(sql,args)).rows[0];if(!r)throw fail(409,'case unavailable or invalid transition');await log(c,a,event,r.id);return r;};
 if(method==='GET'&&!obj){requireAction(a,'special:read');return [200,await tx(a,async c=>{
 const filter=a.role==='AUDITOR'?" WHERE s.lead_id=$1 AND s.status<>'DRAFT'":'';
 const sql=kind==='special-cases'?'SELECT s.* FROM irbiam.special_case s':'SELECT e.* FROM irbiam.special_evidence e JOIN irbiam.special_case s ON s.entity_id=e.entity_id AND s.id=e.case_id';
 return (await c.query(sql+filter+' ORDER BY s.created_at DESC LIMIT 200',filter?[a.id]:[])).rows;
 })];}
 if(method==='POST'&&!obj){const b=await body(req);
 if(kind==='special-cases'){requireAction(a,'special:create');return [201,await tx(a,c=>save(c,'INSERT INTO irbiam.special_case(entity_id,code,au_id,title,scope,authorization_ref,lead_id,maker_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[a.entity_id,str(b.code,64),id(b.au_id),str(b.title),str(b.scope,2000),str(b.authorization_ref,300),id(b.lead_id),a.id],'SPECIAL_CASE_CREATED'))];}
 requireAction(a,'special:collect');if(typeof b.sha256!=='string'||!/^[a-f0-9]{64}$/.test(b.sha256))throw fail(400,'SHA256 reference required');return [201,await tx(a,c=>save(c,'INSERT INTO irbiam.special_evidence(entity_id,case_id,code,evidence_ref,sha256,custody_note,collector_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',[a.entity_id,id(b.case_id),str(b.code,64),str(b.evidence_ref,300),b.sha256,str(b.custody_note,2000),a.id],'SPECIAL_EVIDENCE_REGISTERED'))];}
 if(method==='POST'&&kind==='special-cases'&&obj){
 if(act==='authorize'){requireAction(a,'special:authorize');return [200,await tx(a,c=>save(c,"UPDATE irbiam.special_case SET status='AUTHORIZED',authorizer_id=$2,authorized_at=now() WHERE id=$1 AND maker_id<>$2 AND status='DRAFT' RETURNING *",[id(obj),a.id],'SPECIAL_AUTHORIZED'))];}
 if(act==='submit'){requireAction(a,'special:collect');const b=await body(req);return [200,await tx(a,c=>save(c,"UPDATE irbiam.special_case SET status='SUBMITTED',conclusion_ref=$3,submitted_at=now() WHERE id=$1 AND lead_id=$2 AND status='AUTHORIZED' RETURNING *",[id(obj),a.id,str(b.conclusion_ref,300)],'SPECIAL_SUBMITTED'))];}
 if(act==='close'){requireAction(a,'special:authorize');return [200,await tx(a,c=>save(c,"UPDATE irbiam.special_case SET status='CLOSED',closer_id=$2,closed_at=now() WHERE id=$1 AND maker_id<>$2 AND status='SUBMITTED' RETURNING *",[id(obj),a.id],'SPECIAL_CLOSED'))];}}
 return null;
}
