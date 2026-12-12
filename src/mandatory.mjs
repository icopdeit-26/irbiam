export async function mandatoryRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log}){
 const m=path.match(/^\/api\/mandatory-audits(?:\/([^/]+)\/approve)?$/);if(!m)return null;
 if(method==='GET'&&!m[1]){requireAction(a,'read');return [200,await tx(a,async c=>(await c.query('SELECT * FROM irbiam.mandatory_audit ORDER BY due_date,code LIMIT 200')).rows)];}
 if(method==='POST'&&!m[1]){requireAction(a,'mandatory:create');const b=await body(req);if(typeof b.due_date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(b.due_date))throw fail(400,'due date required');return [201,await tx(a,async c=>{const r=(await c.query('INSERT INTO irbiam.mandatory_audit(entity_id,au_id,regulation_id,code,due_date,rationale,evidence_ref,maker_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[a.entity_id,id(b.au_id),id(b.regulation_id),str(b.code,64),b.due_date,str(b.rationale,2000),str(b.evidence_ref,300),a.id])).rows[0];await log(c,a,'MANDATORY_CREATED',r.id);return r;})];}
 if(method==='POST'&&m[1]){requireAction(a,'mandatory:approve');return [200,await tx(a,async c=>{const r=(await c.query("UPDATE irbiam.mandatory_audit SET status='APPROVED',checker_id=$2,approved_at=now() WHERE id=$1 AND maker_id<>$2 AND status='DRAFT' RETURNING *",[id(m[1]),a.id])).rows[0];if(!r)throw fail(409,'invalid mandatory approval');await log(c,a,'MANDATORY_APPROVED',r.id);return r;})];}
 return null;
}
