export async function governanceRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log}){
 const m=path.match(/^\/api\/(strategy|processes|regulations)(?:\/([^/]+)\/verify)?$/);if(!m)return null;
 const [,kind,obj]=m,table={strategy:'strategic_objective',processes:'business_process',regulations:'regulatory_reference'}[kind];
 const save=async(c,sql,args,event)=>{const row=(await c.query(sql,args)).rows[0];if(!row)throw fail(409,'invalid transition');await log(c,a,event,row.id);return row;};
 if(method==='GET'&&!obj){requireAction(a,'read');return [200,await tx(a,async c=>(await c.query('SELECT * FROM irbiam.'+table+' ORDER BY code LIMIT 200')).rows)];}
 if(method==='POST'&&!obj){requireAction(a,kind==='regulations'?'regulation:create':'master:create');const b=await body(req);
 if(kind==='strategy')return [201,await tx(a,c=>save(c,'INSERT INTO irbiam.strategic_objective(entity_id,code,name,description) VALUES($1,$2,$3,$4) RETURNING *',[a.entity_id,str(b.code,64),str(b.name),str(b.description,2000)],'STRATEGY_CREATED'))];
 if(kind==='processes')return [201,await tx(a,c=>save(c,'INSERT INTO irbiam.business_process(entity_id,code,name,org_id,au_id) SELECT $1,$2,$3,u.org_id,u.id FROM irbiam.auditable_unit u WHERE u.id=$4 RETURNING *',[a.entity_id,str(b.code,64),str(b.name),id(b.au_id)],'PROCESS_CREATED'))];
 const url=str(b.official_url,500);let parsed;try{parsed=new URL(url);}catch{throw fail(400,'invalid source URL');}if(parsed.protocol!=='https:'||parsed.username||parsed.password)throw fail(400,'HTTPS source URL required');
 return [201,await tx(a,c=>save(c,'INSERT INTO irbiam.regulatory_reference(entity_id,code,title,classification,official_url,obligation,applicability,maker_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[a.entity_id,str(b.code,64),str(b.title),str(b.classification,30),url,str(b.obligation,2000),str(b.applicability,2000),a.id],'REGULATION_CREATED'))];
 }
 if(method==='POST'&&kind==='regulations'&&obj){requireAction(a,'regulation:verify');return [200,await tx(a,c=>save(c,"UPDATE irbiam.regulatory_reference SET verification_status='VERIFIED',verified_by=$2,verified_at=now() WHERE id=$1 AND maker_id<>$2 AND verification_status='UNVERIFIED' RETURNING *",[id(obj),a.id],'REGULATION_REVIEWED'))];}
 return null;
}
