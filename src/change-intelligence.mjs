// No external fetch, LLM calls or automatic regulatory conclusion.
export async function changeIntelligenceRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log}){
 const m=path.match(/^\/api\/(regulatory-changes|assistance-drafts)(?:\/([^/]+)\/(approve|review))?$/);if(!m)return null;const [,kind,obj,action]=m,reg=kind==='regulatory-changes',table=reg?'regulatory_change':'assistance_draft';
 const save=async(c,sql,args,event)=>{const r=(await c.query(sql,args)).rows[0];if(!r)throw fail(409,'invalid transition');await log(c,a,event,r.id);return r;};
 if(method==='GET'&&!obj){requireAction(a,reg?'regchange:read':'assist:read');return [200,await tx(a,async c=>(await c.query('SELECT * FROM irbiam.'+table+(!reg&&a.role==='AUDITOR'?' WHERE maker_id=$1':'')+' ORDER BY created_at DESC LIMIT 200',!reg&&a.role==='AUDITOR'?[a.id]:[])).rows)];}
 if(method==='POST'&&!obj){requireAction(a,reg?'regchange:create':'assist:create');const b=await body(req);
 if(reg){if(typeof b.effective_date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(b.effective_date)||!Number.isFinite(Date.parse(b.effective_date))||new Date(b.effective_date).toISOString().slice(0,10)!==b.effective_date||typeof b.action_required!=='boolean')throw fail(400,'date and action flag required');
 return [201,await tx(a,c=>save(c,'INSERT INTO irbiam.regulatory_change(entity_id,reference_id,au_id,code,change_summary,effective_date,impact,action_required,evidence_ref,maker_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *',[a.entity_id,id(b.reference_id),id(b.au_id),str(b.code,64),str(b.change_summary,2000),b.effective_date,str(b.impact,2000),b.action_required,str(b.evidence_ref,300),a.id],'REG_CHANGE_CREATED'))];}
 if(b.classification!=='SYNTHETIC_ONLY')throw fail(400,'synthetic-only attestation required');
 return [201,await tx(a,c=>save(c,'INSERT INTO irbiam.assistance_draft(entity_id,engagement_id,code,purpose,model_ref,source_ref,draft_text,classification,maker_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',[a.entity_id,id(b.engagement_id),str(b.code,64),str(b.purpose,40),str(b.model_ref,160),str(b.source_ref,300),str(b.draft_text,6000),b.classification,a.id],'ASSISTANCE_IMPORTED'))];}
 if(method==='POST'&&obj&&reg&&action==='approve'){requireAction(a,'regchange:approve');return [200,await tx(a,c=>save(c,"UPDATE irbiam.regulatory_change SET status='APPROVED',checker_id=$2,approved_at=now() WHERE id=$1 AND maker_id<>$2 AND status='DRAFT' RETURNING *",[id(obj),a.id],'REG_CHANGE_APPROVED'))];}
 if(method==='POST'&&obj&&!reg&&action==='review'){requireAction(a,'assist:review');const b=await body(req);if(!['ACCEPTED','REJECTED'].includes(b.decision))throw fail(400,'invalid review decision');
 return [200,await tx(a,c=>save(c,"UPDATE irbiam.assistance_draft SET status=$3,checker_id=$2,reviewed_at=now(),review_note=$4 WHERE id=$1 AND maker_id<>$2 AND status='DRAFT' RETURNING *",[id(obj),a.id,b.decision,str(b.review_note,2000)],'ASSISTANCE_REVIEWED'))];}
 return null;
}
