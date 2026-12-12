// Candidate method from development mandate; not a regulatory formula.
export function assuranceScore(x){
 const integer=(n,min,max)=>{if(!Number.isInteger(n)||n<min||n>max)throw new Error('invalid assurance score');return n;};
 const reliance=[x.independence,x.competency,x.methodology,x.evidence_quality,x.reporting].reduce((s,n)=>s+integer(n,1,5),0)/5;
 const factor=reliance>=4?1:reliance>=3?.6:0;
 const effective=.5*integer(x.first_line,0,3)+factor*integer(x.second_line,0,3)+integer(x.skai,0,3)+.5*integer(x.external_coverage,0,3);
 const required=Number(x.required_assurance);if(!Number.isFinite(required)||required<=0)throw new Error('invalid required assurance');
 const gap=Math.max(0,required-effective);return {reliance,factor,effective,required,gap,gapScore:gap/required*100};
}
export async function intelligenceRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log}){
 const r=path.match(/^\/api\/(observations|assurance|risk-signals)(?:\/([^/]+)\/(validate|approve))?$/);if(!r)return null;
 const [,kind,obj,action]=r,run=fn=>tx(a,fn);
 const number=(v)=>{if(typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>1e15)throw fail(400,'invalid numeric value');return v;};
 const date=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))throw fail(400,'invalid date');return v;};
 const save=async(c,sql,args,event)=>{const x=(await c.query(sql,args)).rows[0];if(!x)throw fail(409,'invalid transition');await log(c,a,event,x.id);return x;};
 if(method==='GET'&&!obj){requireAction(a,'read');return [200,await run(async c=>{
  if(kind==='observations')return (await c.query('SELECT * FROM irbiam.risk_observation ORDER BY period_date DESC LIMIT 200')).rows;
  if(kind==='assurance')return (await c.query('SELECT * FROM irbiam.assurance_review ORDER BY period_date DESC LIMIT 200')).rows.map(x=>({...x,calculated:assuranceScore(x)}));
  return (await c.query("WITH latest AS (SELECT DISTINCT ON (risk_id,kind,metric_code) * FROM irbiam.risk_observation WHERE status='VALIDATED' AND period_date<=current_date ORDER BY risk_id,kind,metric_code,period_date DESC) SELECT u.id,u.code,count(l.id) FILTER(WHERE l.kind='RCSA')::int rcsa_count,avg(l.actual) FILTER(WHERE l.kind='RCSA') rcsa_score,count(l.id) FILTER(WHERE l.kind='KRI' AND l.rating='RED')::int kri_red,count(l.id) FILTER(WHERE l.kind='KCI' AND l.rating='RED')::int kci_red,count(l.id) FILTER(WHERE l.kind='APPETITE' AND l.rating='RED')::int appetite_breach FROM irbiam.auditable_unit u LEFT JOIN irbiam.risk k ON k.entity_id=u.entity_id AND k.au_id=u.id LEFT JOIN latest l ON l.entity_id=k.entity_id AND l.risk_id=k.id GROUP BY u.id,u.code ORDER BY u.code")).rows;
 })];}
 if(method==='POST'&&!obj&&kind==='observations'){requireAction(a,'observation:create');const b=await body(req);const rcsa=b.kind==='RCSA';return [201,await run(c=>save(c,'INSERT INTO irbiam.risk_observation(entity_id,risk_id,control_id,kind,metric_code,period_date,actual,amber_limit,red_limit,direction,evidence_ref,maker_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *',[a.entity_id,id(b.risk_id),b.control_id?id(b.control_id):null,str(b.kind,20),str(b.metric_code,64),date(b.period_date),number(b.actual),rcsa?null:number(b.amber_limit),rcsa?null:number(b.red_limit),rcsa?null:str(b.direction,20),str(b.evidence_ref,300),a.id],'OBSERVATION_CREATED'))];}
 if(method==='POST'&&kind==='observations'&&action==='validate'){requireAction(a,'observation:validate');return [200,await run(c=>save(c,"UPDATE irbiam.risk_observation SET status='VALIDATED',checker_id=$2,validated_at=now() WHERE id=$1 AND maker_id<>$2 AND status='DRAFT' RETURNING *",[id(obj),a.id],'OBSERVATION_VALIDATED'))];}
 if(method==='POST'&&!obj&&kind==='assurance'){requireAction(a,'assurance:create');const b=await body(req);try{assuranceScore(b);}catch{throw fail(400,'invalid assurance values');}return [201,await run(c=>save(c,'INSERT INTO irbiam.assurance_review(entity_id,au_id,period_date,provider,first_line,second_line,skai,external_coverage,independence,competency,methodology,evidence_quality,reporting,required_assurance,evidence_ref,maker_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *',[a.entity_id,id(b.au_id),date(b.period_date),str(b.provider,160),b.first_line,b.second_line,b.skai,b.external_coverage,b.independence,b.competency,b.methodology,b.evidence_quality,b.reporting,number(b.required_assurance),str(b.evidence_ref,300),a.id],'ASSURANCE_CREATED'))];}
 if(method==='POST'&&kind==='assurance'&&action==='approve'){requireAction(a,'assurance:approve');return [200,await run(c=>save(c,"UPDATE irbiam.assurance_review SET status='APPROVED',checker_id=$2,approved_at=now() WHERE id=$1 AND maker_id<>$2 AND status='DRAFT' RETURNING *",[id(obj),a.id],'ASSURANCE_APPROVED'))];}
 return null;
}
