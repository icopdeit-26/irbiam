export const maturityWeights=Object.freeze({GOVERNANCE:15,RISK_MANAGEMENT:15,RED:15,DATA_QUALITY:10,UNIVERSE:10,RISK_ASSESSMENT:10,ASSURANCE:5,RESOURCE:5,DYNAMIC_RBAP:10,CONTINUOUS_IMPROVEMENT:5});
export const controls=Array.from({length:20},(_,i)=>'C'+String(i+1).padStart(2,'0'));
export const gates=['CRITICAL_COMPLIANCE','SECURITY','BACKUP_RESTORE','ACCESS_REVIEW','DATA_MIGRATION','PERFORMANCE','WORKFLOW','BUSINESS_OWNER','RELEASE_APPROVAL','OPERATIONS'];
export function evaluateReadiness(rows){
 const accepted=rows.filter(x=>x.status==='ACCEPTED'),of=(kind,code)=>accepted.find(x=>x.kind===kind&&x.item_code===code);
 const mandatoryPass=controls.filter(code=>of('CONTROL',code)?.result==='PASS').length;
 const gatePass=gates.filter(code=>of('GATE',code)?.result==='PASS').length;
 const uats=accepted.filter(x=>x.kind==='UAT'),uatPass=uats.filter(x=>x.result==='PASS').length;
 const complete=Object.keys(maturityWeights).every(code=>{const x=of('MATURITY',code);return x&&Number.isInteger(x.rating)&&x.rating>=1&&x.rating<=5;});
 const maturity=complete?Object.entries(maturityWeights).reduce((sum,[code,w])=>sum+w*of('MATURITY',code).rating/5,0):null;
 const failed=accepted.filter(x=>x.result==='FAIL'),critical=failed.filter(x=>x.critical||x.kind==='CONTROL'||x.kind==='GATE').length;
 const go=mandatoryPass===20&&gatePass===gates.length&&uatPass>=600&&failed.length===0&&maturity!==null&&maturity>=90;
 return {decision:critical>0?'NO-GO':go?'GO_CANDIDATE':'HOLD',mandatoryPass,mandatoryTotal:20,gatePass,gateTotal:gates.length,uatPass,uatTarget:600,criticalFailures:critical,maturity,acceptedEvidence:accepted.length,productionCertified:false};
}
export async function readinessRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log}){
 const m=path.match(/^\/api\/(readiness|readiness-summary)(?:\/([^/]+)(?:\/(accept))?)?$/);if(!m)return null;const [,kind,obj,action]=m;
 if(method==='GET'&&kind==='readiness-summary'&&obj){requireAction(a,'readiness:read');return [200,await tx(a,async c=>evaluateReadiness((await c.query('SELECT * FROM irbiam.readiness_evidence WHERE release_ref=$1',[str(decodeURIComponent(obj),80)])).rows))];}
 if(method==='GET'&&kind==='readiness'&&!obj){requireAction(a,'readiness:read');return [200,await tx(a,async c=>(await c.query('SELECT * FROM irbiam.readiness_evidence ORDER BY created_at DESC LIMIT 200')).rows)];}
 if(method==='POST'&&kind==='readiness'&&!obj){requireAction(a,'readiness:create');const b=await body(req),k=b.kind,code=str(b.item_code,80);if(!['CONTROL','UAT','MATURITY','GATE'].includes(k)||typeof b.critical!=='boolean'||k==='CONTROL'&&!controls.includes(code)||k==='GATE'&&!gates.includes(code)||k==='MATURITY'&&!Object.hasOwn(maturityWeights,code)||k==='UAT'&&!/^UAT-[0-9]{3,6}$/.test(code))throw fail(400,'invalid evidence item');
 const rating=k==='MATURITY'?b.rating:null;if(k==='MATURITY'&&(!Number.isInteger(rating)||rating<1||rating>5)||k!=='MATURITY'&&!['PASS','FAIL','NOT_RUN'].includes(b.result))throw fail(400,'invalid result');
 return [201,await tx(a,async c=>{const x=(await c.query('INSERT INTO irbiam.readiness_evidence(entity_id,release_ref,kind,item_code,result,rating,critical,evidence_ref,notes,maker_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *',[a.entity_id,str(b.release_ref,80),k,code,k==='MATURITY'?'SCORE':b.result,rating,b.critical,str(b.evidence_ref,300),str(b.notes,2000),a.id])).rows[0];await log(c,a,'READINESS_EVIDENCE_CREATED',x.id);return x;})];}
 if(method==='POST'&&kind==='readiness'&&obj&&action==='accept'){requireAction(a,'readiness:accept');return [200,await tx(a,async c=>{const x=(await c.query("UPDATE irbiam.readiness_evidence SET status='ACCEPTED',checker_id=$2,accepted_at=now() WHERE id=$1 AND maker_id<>$2 AND status='DRAFT' RETURNING *",[id(obj),a.id])).rows[0];if(!x)throw fail(409,'evidence unavailable');await log(c,a,'READINESS_EVIDENCE_ACCEPTED',x.id);return x;})];}
 return null;
}
