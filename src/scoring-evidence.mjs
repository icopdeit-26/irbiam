import {assuranceScore} from './intelligence.mjs';
// Candidate mapping under development mandate; not an approved bank methodology.
export const mappingVersion='PILOT-EVIDENCE-1';
export function countScore(n){if(!Number.isInteger(n)||n<0)throw Error('invalid count');return n===0?5:n===1?4:n===2?3:n===3?2:1;}
export function failureScore(n){if(!Number.isInteger(n)||n<0)throw Error('invalid count');return n===0?5:n<=2?4:n<=5?3:n<=10?2:1;}
export function overdueScore(n){if(!Number.isInteger(n)||n<0)throw Error('invalid count');return n===0?5:n===1?4:n<=3?3:n<=5?2:1;}
export function summarizeEvidence(raw){
 const {risks,observations,impacts,assurance,mandatory,overdue}=raw;
 const rcsa=observations.filter(x=>x.kind==='RCSA'),kri=observations.filter(x=>x.kind==='KRI');
 const covered=xs=>risks.length>0&&risks.every(r=>xs.some(x=>x.risk_id===r.id));
 const missing=[];if(!covered(rcsa))missing.push('RCSA_COVERAGE');if(!covered(kri))missing.push('KRI_COVERAGE');if(!assurance)missing.push('APPROVED_ASSURANCE');
 const controlFailures=impacts.filter(x=>x.failed_control_id).length;
 const redKri=kri.filter(x=>x.rating==='RED').length;
 return {mappingVersion,missing,derived:{rcsa:covered(rcsa)?rcsa.reduce((s,x)=>s+Number(x.actual),0)/rcsa.length:null,kriRed:covered(kri)?countScore(redKri):null,redControlFailure:failureScore(controlFailures),overdueAction:overdueScore(overdue.length),assuranceGap:assurance?assuranceScore(assurance).gapScore:null,mandatory:mandatory.length>0,material:impacts.some(x=>x.severity===4)},counts:{risks:risks.length,rcsa:rcsa.length,kri:kri.length,redKri,controlFailures,overdue:overdue.length},limitations:['Coverage by risk is a pilot proxy, not verification of every required metric.','Zero failure/overdue counts require explicit source completeness attestation.','Repeat findings, last audit, design and operating effectiveness remain manual.','Material override derives Critical severity only; loss aggregation discrepancy remains open.'],sources:raw};
}
export async function loadEvidence(c,au,year){
 const q=await c.query(`WITH scope AS(SELECT entity_id,id FROM irbiam.auditable_unit WHERE id=$1),
 risks AS(SELECT r.id FROM irbiam.risk r JOIN scope s ON s.entity_id=r.entity_id AND s.id=r.au_id),
 obs AS(SELECT DISTINCT ON(o.risk_id,o.kind,o.metric_code) o.id,o.risk_id,o.kind,o.metric_code,o.actual,o.rating,o.period_date,o.validated_at FROM irbiam.risk_observation o JOIN risks r ON r.id=o.risk_id WHERE o.status='VALIDATED' AND o.kind IN ('RCSA','KRI') AND o.period_date BETWEEN (current_date-interval '12 months')::date AND current_date ORDER BY o.risk_id,o.kind,o.metric_code,o.period_date DESC,o.id),
 impacts AS(SELECT i.id,i.event_id,i.failed_control_id,i.severity,i.validated_at,e.occurred_at FROM irbiam.incident_impact i JOIN irbiam.risk_event e ON e.entity_id=i.entity_id AND e.id=i.event_id JOIN risks r ON r.id=e.risk_id WHERE i.status='VALIDATED' AND e.status='VALIDATED' AND e.occurred_at>now()-interval '12 months' AND e.occurred_at<=now()),
 assurance AS(SELECT a.* FROM irbiam.assurance_review a JOIN scope s ON s.entity_id=a.entity_id AND s.id=a.au_id WHERE a.status='APPROVED' AND a.period_date BETWEEN (current_date-interval '12 months')::date AND current_date ORDER BY a.period_date DESC,a.id LIMIT 1),
 mandatory AS(SELECT m.id,m.code,m.due_date FROM irbiam.mandatory_audit m JOIN scope s ON s.entity_id=m.entity_id AND s.id=m.au_id WHERE m.status='APPROVED' AND extract(year FROM m.due_date)<=$2),
 overdue AS(SELECT f.id,f.due_date,f.status FROM irbiam.finding f JOIN irbiam.engagement e ON e.entity_id=f.entity_id AND e.id=f.engagement_id JOIN scope s ON s.entity_id=e.entity_id AND s.id=e.au_id WHERE f.status IN ('OPEN','SUBMITTED') AND f.due_date<current_date)
 SELECT jsonb_build_object('asOf',now(),'planYear',$2::integer,'risks',coalesce((SELECT jsonb_agg(r ORDER BY r.id) FROM risks r),'[]'),'observations',coalesce((SELECT jsonb_agg(o ORDER BY o.id) FROM obs o),'[]'),'impacts',coalesce((SELECT jsonb_agg(i ORDER BY i.id) FROM impacts i),'[]'),'assurance',(SELECT to_jsonb(a) FROM assurance a),'mandatory',coalesce((SELECT jsonb_agg(m ORDER BY m.id) FROM mandatory m),'[]'),'overdue',coalesce((SELECT jsonb_agg(f ORDER BY f.id) FROM overdue f),'[]')) AS evidence FROM scope`,[au,year]);
 return q.rows[0]?summarizeEvidence(q.rows[0].evidence):null;
}
export function applyEvidence(input,evidence,attestation){
 if(!evidence||evidence.missing.length)throw Error('missing validated source coverage');
 if(typeof attestation!=='string'||attestation.trim().length<15||attestation.length>2000)throw Error('source completeness attestation required');
 if(!Array.isArray(input.control)||input.control.length!==9||!Array.isArray(input.priority)||input.priority.length!==5||typeof input.mandatory!=='boolean'||typeof input.material!=='boolean')throw Error('invalid assessment input');
 const control=[...input.control],priority=[...input.priority],d=evidence.derived;
 control[2]=d.rcsa;control[4]=d.redControlFailure;control[5]=d.kriRed;control[7]=d.overdueAction;priority[0]=d.assuranceGap;
 return {...input,control,priority,mandatory:input.mandatory||d.mandatory,material:input.material||d.material,evidenceSnapshot:{...evidence,attestation:attestation.trim()}};
}
