// Administrative synthetic fixture only. Caller owns the transaction.
import {assess,capacity,plan} from '../src/engine.mjs';
import {drawSample} from '../src/sampling.mjs';
import {createHash} from 'node:crypto';
export async function seedAuditLifecycle({q,e,u,auditors,auditor,cae}){
 const pid=u('audit-plan',1),mid=u('methodology',1),board=u('role','BOARD_REVIEWER'),auditee=u('role','AUDITEE');
 const existing=(await q('SELECT id,status,rationale FROM irbiam.audit_plan WHERE entity_id=$1 AND id=$2',[e,pid])).rows[0];
 if(existing){if(existing.status!=='APPROVED'||existing.rationale!=='SYNTHETIC-AUDIT-LIFECYCLE-V1')throw Error('synthetic audit plan collision');return;}
 const params={version:'SYNTHETIC-PILOT-V1',inherent:[18,10,10,10,14,12,10,10,6],control:[15,20,10,15,15,5,10,5,5],priority:[55,15,10,10,5,5],cefCap:.8,timeWindowMonths:36,priorityThresholds:[45,35,25],residualThresholds:[50,35,20],mandatoryMinimum:3};
 await q('INSERT INTO irbiam.methodology_version(entity_id,id,version,parameters,maker_id) VALUES($1,$2,$3,$4,$5)',[e,mid,params.version,JSON.stringify(params),auditor]);
 await q("UPDATE irbiam.methodology_version SET status='APPROVED',checker_id=$3,approved_at=now() WHERE entity_id=$1 AND id=$2",[e,mid,cae]);
 const items=[];
 for(let n=1;n<=60;n++){
 const aid=u('assessment',n),au=u('au',n),inputs={inherent:Array.from({length:9},(_,k)=>1+(n+k)%5),control:Array.from({length:9},(_,k)=>1+(n+k+2)%5),priority:[(n%5)*20,6+n%36,(n%4)*25,(n%6)*15,(n%3)*30],mandatory:n<=5,material:n%13===0},results=assess(inputs,params);
 await q('INSERT INTO irbiam.assessment(entity_id,id,au_id,methodology_id,inputs,results,rationale,evidence_ref,maker_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[e,aid,au,mid,JSON.stringify(inputs),JSON.stringify(results),'Fictional manual scoring exercise; not evidence-derived bank rating','SYNTHETIC-ASSESS-'+n,auditor]);
 await q("UPDATE irbiam.assessment SET status='APPROVED',checker_id=$3,approved_at=now() WHERE entity_id=$1 AND id=$2",[e,aid,cae]);
 items.push({id:au,assessment_id:aid,mandatory:inputs.mandatory,due:n<=40,hours:50000,category:results.category,priority:results.priority});
 }
 const ci={auditors:12,workingDays:245,hoursPerDay:7.5,nonAuditHours:5887,coSourceHours:600,buffer:.1},available=Math.floor(capacity(ci).planned*100),p=plan(items,available);
 if(p.approvalBlocked||p.used!==1500000||p.rows.filter(x=>x.status==='Planned').length!==30)throw Error('unexpected synthetic plan capacity');
 await q('INSERT INTO irbiam.audit_plan(entity_id,id,plan_year,version,available_hours,mandatory_hours,planned_hours,capacity_input,rationale,maker_id) VALUES($1,$2,2026,1,$3,$4,$5,$6,$7,$8)',[e,pid,available/100,p.mandatoryHours/100,p.used/100,JSON.stringify(ci),'SYNTHETIC-AUDIT-LIFECYCLE-V1',cae]);
 for(const [i,x] of p.rows.entries())await q('INSERT INTO irbiam.audit_plan_item(entity_id,plan_id,au_id,assessment_id,rank,mandatory,due,hours,disposition) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[e,pid,x.id,x.assessment_id,i+1,x.mandatory,x.due,x.hours/100,x.status]);
 await q("UPDATE irbiam.audit_plan SET status='APPROVED',checker_id=$3,approved_at=now() WHERE entity_id=$1 AND id=$2",[e,pid,board]);
 const bid=u('resource-budget',1);
 await q("INSERT INTO irbiam.resource_budget(entity_id,id,plan_id,internal_hours,external_hours,internal_rate_idr,external_rate_idr,travel_idr,other_idr,budget_limit_idr,evidence_ref,maker_id) VALUES($1,$2,$3,14400,600,350000,1200000,25000000,0,6000000000,'SYNTHETIC-BUDGET',$4)",[e,bid,pid,cae]);
 await q("UPDATE irbiam.resource_budget SET status='APPROVED',checker_id=$3,approved_at=now() WHERE entity_id=$1 AND id=$2",[e,bid,board]);
 for(const [i,x] of p.rows.filter(x=>x.status==='Planned').entries()){
 const n=i+1,eid=u('engagement',n),lead=auditors[i%auditors.length],wp=u('paper',n),sample=u('sample',n),time=u('timesheet',n);
 await q('INSERT INTO irbiam.engagement(entity_id,id,plan_id,au_id,code,objective,scope,lead_id,auditee_id,maker_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[e,eid,pid,x.id,'DEMO-ENG'+n,'Fictional assessment of control effectiveness','Synthetic transaction sample',lead,auditee,cae]);
 const population=Array.from({length:20},(_,j)=>'DEMO-TX'+n+'-'+(j+1)),seed=createHash('sha256').update('SYNTHETIC-SAMPLE-'+n).digest('hex'),d=drawSample(population,5,'RANDOM',seed);
 await q("INSERT INTO irbiam.audit_sample(entity_id,id,engagement_id,code,method,population,population_hash,sample_size,selected,seed,algorithm,rationale,evidence_ref,maker_id) VALUES($1,$2,$3,$4,'RANDOM',$5,$6,5,$7,$8,$9,'Synthetic deterministic sample','SYNTHETIC-POPULATION',$10)",[e,sample,eid,'DEMO-SAMPLE'+n,JSON.stringify(d.population),d.populationHash,JSON.stringify(d.selected),d.seed,d.algorithm,lead]);
 await q("UPDATE irbiam.audit_sample SET status='APPROVED',checker_id=$3,approved_at=now() WHERE entity_id=$1 AND id=$2",[e,sample,cae]);
 await q('INSERT INTO irbiam.working_paper(entity_id,id,engagement_id,code,procedure_text,evidence_ref,conclusion,maker_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[e,wp,eid,'DEMO-WP'+n,'Inspect fictional sample and record exceptions','SYNTHETIC-WP-'+n,'Fictional control exceptions',lead]);
 await q("UPDATE irbiam.working_paper SET status='SUBMITTED' WHERE entity_id=$1 AND id=$2",[e,wp]);
 await q("UPDATE irbiam.working_paper SET status='APPROVED',checker_id=$3,approved_at=now() WHERE entity_id=$1 AND id=$2",[e,wp,cae]);
 await q("INSERT INTO irbiam.audit_timesheet(entity_id,id,engagement_id,auditor_id,work_date,minutes,activity,description,evidence_ref) VALUES($1,$2,$3,$4,'2025-12-01',120,'FIELDWORK','Synthetic fieldwork','SYNTHETIC-TIME')",[e,time,eid,lead]);
 await q("UPDATE irbiam.audit_timesheet SET status='SUBMITTED' WHERE entity_id=$1 AND id=$2",[e,time]);
 await q("UPDATE irbiam.audit_timesheet SET status='APPROVED',checker_id=$3,approved_at=now() WHERE entity_id=$1 AND id=$2",[e,time,cae]);
 for(let j=1;j<=5;j++){const fid=u('finding',i*5+j);await q("INSERT INTO irbiam.finding(entity_id,id,engagement_id,paper_id,code,condition_text,criteria,cause,consequence,corrective_action,rating,due_date,maker_id,owner_id) VALUES($1,$2,$3,$4,$5,'Fictional exception','Synthetic criterion','Synthetic cause','Synthetic consequence','Synthetic corrective action',$6,'2027-03-31',$7,$8)",[e,fid,eid,wp,'DEMO-F'+(i*5+j),['LOW','MEDIUM','HIGH','CRITICAL','MEDIUM'][j-1],lead,auditee]);if(n>10||j<=3)await q("UPDATE irbiam.finding SET status='OPEN',reviewer_id=$3 WHERE entity_id=$1 AND id=$2",[e,fid,cae]);}
 if(n>10){await q("UPDATE irbiam.engagement SET status='REPORTED',report_ref=$3,reported_at=now() WHERE entity_id=$1 AND id=$2",[e,eid,'SYNTHETIC-REPORT-'+n]);
 for(let j=1;j<=5;j++){const fid=u('finding',i*5+j);if(n>20||j<=2)await q("UPDATE irbiam.finding SET status='SUBMITTED',remediation_ref=$3,submitted_at=now() WHERE entity_id=$1 AND id=$2",[e,fid,'SYNTHETIC-REMEDIATION-'+n+'-'+j]);if(n>20)await q("UPDATE irbiam.finding SET status='CLOSED',validator_id=$3,closed_at=now() WHERE entity_id=$1 AND id=$2",[e,fid,cae]);}
 if(n>20)await q("UPDATE irbiam.engagement SET status='CLOSED',closed_at=now() WHERE entity_id=$1 AND id=$2",[e,eid]);}
 }
}
