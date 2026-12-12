import {createHash,randomBytes} from 'node:crypto';
const digest=s=>createHash('sha256').update(s).digest('hex');
export function drawSample(population,size,method,seed){
 if(!Array.isArray(population)||population.length<1||population.length>500||population.some(x=>typeof x!=='string'||!/^[A-Za-z0-9_.:-]{1,64}$/.test(x))||new Set(population).size!==population.length||!Number.isInteger(size)||size<1||size>population.length||!['RANDOM','SYSTEMATIC'].includes(method)||typeof seed!=='string'||!/^[a-f0-9]{64}$/.test(seed))throw Error('invalid population or sample parameters');
 // Canonical input ordering makes random selection reproducible, systematic preserves submitted order.
 const list=method==='RANDOM'?[...population].sort():[...population];
 const populationHash=digest(JSON.stringify(list));let selected;
 if(method==='RANDOM'){selected=list.map(x=>({x,h:digest(seed+':'+x)})).sort((a,b)=>a.h<b.h?-1:a.h>b.h?1:a.x<b.x?-1:1).slice(0,size).map(x=>x.x);}
 else {const interval=list.length/size;const fraction=parseInt(digest(seed).slice(0,12),16)/2**48;selected=Array.from({length:size},(_,i)=>list[Math.floor((i+fraction)*interval)]);}
 return {population:list,populationHash,selected,seed,algorithm:'PILOT-SAMPLE-1'};
}
export async function samplingRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log}){
 const m=path.match(/^\/api\/samples(?:\/([^/]+)\/approve)?$/);if(!m)return null;
 if(method==='GET'&&!m[1]){requireAction(a,'execution:read');return [200,await tx(a,async c=>(await c.query('SELECT s.* FROM irbiam.audit_sample s JOIN irbiam.engagement e ON e.entity_id=s.entity_id AND e.id=s.engagement_id '+(a.role==='AUDITOR'?'WHERE e.lead_id=$1 ':'')+'ORDER BY s.created_at DESC LIMIT 100',a.role==='AUDITOR'?[a.id]:[])).rows)];}
 if(method==='POST'&&!m[1]){requireAction(a,'paper:create');const b=await body(req);let draw;try{draw=drawSample(b.population,b.sample_size,b.method,randomBytes(32).toString('hex'));}catch{throw fail(400,'invalid sample parameters');}return [201,await tx(a,async c=>{
 const args=[a.entity_id,id(b.engagement_id),str(b.code,64),b.method,JSON.stringify(draw.population),draw.populationHash,b.sample_size,JSON.stringify(draw.selected),draw.seed,draw.algorithm,str(b.rationale,2000),str(b.evidence_ref,300),a.id];
 const r=(await c.query('INSERT INTO irbiam.audit_sample(entity_id,engagement_id,code,method,population,population_hash,sample_size,selected,seed,algorithm,rationale,evidence_ref,maker_id) VALUES('+args.map((_,i)=>'$'+(i+1)).join(',')+') RETURNING *',args)).rows[0];await log(c,a,'SAMPLE_CREATED',r.id);return r;})];}
 if(method==='POST'&&m[1]){requireAction(a,'paper:approve');return [200,await tx(a,async c=>{
 const x=(await c.query("SELECT * FROM irbiam.audit_sample WHERE id=$1 AND status='DRAFT' AND maker_id<>$2 FOR UPDATE",[id(m[1]),a.id])).rows[0];if(!x)throw fail(409,'sample unavailable');const check=drawSample(x.population,x.sample_size,x.method,x.seed);if(check.populationHash!==x.population_hash||JSON.stringify(check.selected)!==JSON.stringify(x.selected))throw fail(409,'sample integrity mismatch');
 const r=(await c.query("UPDATE irbiam.audit_sample SET status='APPROVED',checker_id=$2,approved_at=now() WHERE id=$1 RETURNING *",[x.id,a.id])).rows[0];await log(c,a,'SAMPLE_APPROVED',r.id);return r;})];}
 return null;
}
