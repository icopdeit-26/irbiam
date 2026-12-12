// Assessment-based audit exposure, NOT regulatory bank risk profile or RBBR.
export function heatmap(rows){
 const matrix=Array.from({length:4},()=>Array(4).fill(0));let unassessed=0;
 const band=x=>x>=70?4:x>=50?3:x>=30?2:1;
 for(const r of rows){if(r.iri===null||r.iri===undefined||r.residual_category===null||r.residual_category===undefined){unassessed++;continue;}const i=Number(r.iri),j=Number(r.residual_category);if(!Number.isFinite(i)||i<0||i>100||!Number.isInteger(j)||j<1||j>4){unassessed++;continue;}matrix[band(i)-1][j-1]++;}
 return {matrix,unassessed,assessed:rows.length-unassessed,total:rows.length,inherentBands:'PILOT-30-50-70',rows};
}
export async function profileRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log}){
 const m=path.match(/^\/api\/(taxonomy|taxonomy-assignments|audit-risk-heatmap)(?:\/([^/]+)\/approve)?$/);if(!m)return null;const [,kind,obj]=m;
 if(method==='GET'&&!obj){requireAction(a,'read');return [200,await tx(a,async c=>{
  if(kind==='audit-risk-heatmap'){const rows=(await c.query("SELECT u.id,u.code,u.name,x.id assessment_id,x.approved_at,x.results->>'iri' iri,x.results->>'rri' rri,x.results->>'residualCategory' residual_category,x.results->>'category' priority_category FROM irbiam.auditable_unit u LEFT JOIN LATERAL (SELECT id,approved_at,results FROM irbiam.assessment WHERE entity_id=u.entity_id AND au_id=u.id AND status='APPROVED' ORDER BY approved_at DESC,id DESC LIMIT 1) x ON true ORDER BY u.code")).rows;return heatmap(rows);}
  return (await c.query('SELECT * FROM irbiam.'+(kind==='taxonomy'?'risk_taxonomy':'risk_taxonomy_assignment')+' ORDER BY created_at DESC LIMIT 200')).rows;
 })];}
 if(kind==='audit-risk-heatmap')return null;
 const save=async(c,sql,args,event)=>{const r=(await c.query(sql,args)).rows[0];if(!r)throw fail(409,'invalid taxonomy transition');await log(c,a,event,r.id);return r;};
 if(method==='POST'&&!obj){requireAction(a,'taxonomy:create');const b=await body(req);
 if(kind==='taxonomy')return [201,await tx(a,c=>save(c,'INSERT INTO irbiam.risk_taxonomy(entity_id,parent_id,code,name,maker_id) VALUES($1,$2,$3,$4,$5) RETURNING *',[a.entity_id,b.parent_id?id(b.parent_id):null,str(b.code,64),str(b.name),a.id],'TAXONOMY_CREATED'))];
 return [201,await tx(a,c=>save(c,'INSERT INTO irbiam.risk_taxonomy_assignment(entity_id,risk_id,taxonomy_id,evidence_ref,maker_id) VALUES($1,$2,$3,$4,$5) RETURNING *',[a.entity_id,id(b.risk_id),id(b.taxonomy_id),str(b.evidence_ref,300),a.id],'TAXONOMY_ASSIGNED'))];}
 if(method==='POST'&&obj){requireAction(a,'taxonomy:approve');return [200,await tx(a,c=>save(c,"UPDATE irbiam."+(kind==='taxonomy'?'risk_taxonomy':'risk_taxonomy_assignment')+" SET status='APPROVED',checker_id=$2,approved_at=now() WHERE id=$1 AND maker_id<>$2 AND status='DRAFT' RETURNING *",[id(obj),a.id],'TAXONOMY_APPROVED'))];}
 return null;
}
