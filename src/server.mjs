import http from 'node:http';
import {deploymentConfig,checkDatabaseReadiness} from './deployment.mjs';
import {migrationManifest,migrationReadiness} from './migration-ledger.mjs';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {parseMfaKey,decryptSecret,verifyTotp} from './mfa.mjs';
import {assess,plan,capacity} from './engine.mjs';
import {authorizedPages,landingPage} from './navigation.mjs';
import {executiveRoute} from './executive.mjs';
import {dynamicRoute} from './dynamic.mjs';
import {executionRoute} from './execution.mjs';
import {intelligenceRoute} from './intelligence.mjs';
import {governanceRoute} from './governance.mjs';
import {readinessRoute} from './readiness.mjs';
import {mandatoryRoute} from './mandatory.mjs';
import {feedbackRoute} from './feedback.mjs';
import {loadEvidence,applyEvidence} from './scoring-evidence.mjs';
import {profileRoute} from './profile.mjs';
import {redGovernanceRoute} from './red-governance.mjs';
import {forwardRiskRoute} from './forward-risk.mjs';
import {resourceRoute} from './resources.mjs';
import {samplingRoute} from './sampling.mjs';
import {qualityRoute} from './quality.mjs';
import {timesheetRoute} from './timesheet.mjs';
import {specialAuditRoute} from './special-audit.mjs';
import {monitoringRoute} from './monitoring.mjs';
import {changeIntelligenceRoute} from './change-intelligence.mjs';
import {allowed,cookieToken,hashPassword,newToken,tokenHash,verifyPassword} from './identity.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail=(status,message)=>Object.assign(new Error(message),{status});
const masters=Object.freeze({organization_unit:{parent:null},auditable_unit:{parent:'org_id'},risk:{parent:'au_id'},control:{parent:'risk_id'}});
function str(v,max=160){if(typeof v!=='string'||!v.trim()||v.length>max)throw fail(400,'invalid text');return v.trim();}
function id(v){if(typeof v!=='string'||!uuid.test(v))throw fail(400,'invalid id');return v;}
function amount(v){if(typeof v!=='string'||!/^\d{1,24}$/.test(v))throw fail(400,'IDR must be a nonnegative integer string');return v;}
function date(v){if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v)||!Number.isFinite(Date.parse(v)))throw fail(400,'invalid UTC timestamp');return v;}
async function body(req){if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw fail(415,'JSON required');let size=0;const parts=[];for await(const b of req){size+=b.length;if(size>16384)throw fail(413,'payload too large');parts.push(b);}try{const obj=JSON.parse(Buffer.concat(parts));if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error();return obj;}catch{throw fail(400,'invalid JSON');}}
function send(res,status,value,headers={}){res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",...headers});res.end(typeof value==='string'?value:JSON.stringify(value));}
export async function createApp({pool,authPool,origin,secure=true,requireMfa=secure,mfaKeyHex=process.env.MFA_KEY_HEX}){
 if(!pool||!authPool||pool===authPool||!origin||(!secure&&process.env.NODE_ENV!=='test')||(secure&&!origin.startsWith('https://')))throw new Error('HTTPS origin required except in tests');
 if(secure&&!requireMfa)throw new Error('MFA mandatory for HTTPS application');
 const validateRole=async(p,role,other)=>{const r=(await p.query('SELECT pg_has_role(current_user,$1,\'MEMBER\') AS allowed,pg_has_role(current_user,$2,\'MEMBER\') AS other,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb FROM pg_roles WHERE rolname=current_user',[role,other])).rows[0];if(!r?.allowed||r.other||r.rolsuper||r.rolbypassrls||r.rolcreaterole||r.rolcreatedb)throw Error('database role separation required');};
 await validateRole(pool,'irbiam_app','irbiam_auth');await validateRole(authPool,'irbiam_auth','irbiam_app');
 const manifest=await migrationManifest();
 const mfaKey=requireMfa?parseMfaKey(mfaKeyHex):null;
 const dummy=await hashPassword(newToken());
 const limiter=new Map();const maxAttempts=12;
 async function authenticate(req){const t=cookieToken(req.headers.cookie);if(!t)throw fail(401,'authentication required');const r=await authPool.query("SELECT a.id,a.entity_id,a.username,a.role FROM irbiam_identity.session s JOIN irbiam_identity.account a ON a.id=s.account_id WHERE s.token_hash=$1 AND s.expires_at>now() AND a.active",[tokenHash(t)]);if(!r.rowCount)throw fail(401,'session expired');return r.rows[0];}
 async function tx(actor,fn){const c=await pool.connect();try{await c.query('BEGIN');await c.query("SELECT set_config('irbiam.entity_id',$1,true),set_config('irbiam.actor_id',$2,true)",[actor.entity_id,actor.id]);const out=await fn(c);await c.query('COMMIT');return out;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
 function requireAction(actor,action){if(!allowed(actor.role,action))throw fail(403,'permission denied');}
 async function log(c,a,action,object){await c.query('INSERT INTO irbiam.activity_log(entity_id,actor_id,action,object_id) VALUES($1,$2,$3,$4)',[a.entity_id,a.id,action,object]);}
 const cookie=(v,age)=>'irbiam_session='+v+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+age+(secure?'; Secure':'');
 return http.createServer(async(req,res)=>{try{
 const path=new URL(req.url,'http://localhost').pathname,method=req.method;
 if(method==='GET'&&['/','/app.js','/style.css','/workspace.mjs'].includes(path)){const f=path==='/'?'index.html':path.slice(1);const content=await readFile(new URL('../public/'+f,import.meta.url),'utf8');return send(res,200,content,{'content-type':f.endsWith('.html')?'text/html; charset=utf-8':f.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8'});}
 if(method==='GET'&&path==='/health')return send(res,200,{status:'alive'});
 if(method==='GET'&&path==='/ready'){let ready=false;try{ready=await checkDatabaseReadiness(pool,authPool)&&await migrationReadiness(pool,authPool,manifest);}catch{}return send(res,ready?200:503,{status:ready?'ready':'unavailable'});}
 if(!path.startsWith('/api/'))throw fail(404,'not found');
 if(method!=='GET'&&req.headers.origin!==origin)throw fail(403,'origin rejected');
 if(method==='POST'&&path==='/api/login'){
  const b=await body(req);const user=str(b.username,100).toLowerCase();if(typeof b.password!=='string'||b.password.length>128)throw fail(400,'invalid credentials');
  const key=req.socket.remoteAddress||'unknown';const now=Date.now();for(const [k,v] of limiter)if(v.until<now)limiter.delete(k);
  const state=limiter.get(key)||{n:0,until:now+60000};if(state.n>=maxAttempts)throw fail(429,'try later');if(limiter.size>=10000&&!limiter.has(key))throw fail(429,'try later');state.n++;limiter.set(key,state);
  const r=await authPool.query('SELECT id,password_hash,active,mfa_secret_encrypted FROM irbiam_identity.account WHERE username=$1',[user]);const a=r.rows[0];const valid=await verifyPassword(b.password,a?.password_hash||dummy);if(!valid||!a?.active)throw fail(401,'invalid credentials');
  let step=null;if(requireMfa){if(!a.mfa_secret_encrypted)throw fail(401,'MFA enrollment required');let secret;try{secret=decryptSecret(a.mfa_secret_encrypted,mfaKey,a.id);}catch{throw fail(401,'MFA unavailable');}step=verifyTotp(secret,b.otp);if(step===null)throw fail(401,'invalid MFA code');}
  const t=newToken(),old=cookieToken(req.headers.cookie),db=await authPool.connect();
  try{await db.query('BEGIN');const current=(await db.query('SELECT password_hash,active,mfa_secret_encrypted FROM irbiam_identity.account WHERE id=$1 FOR UPDATE',[a.id])).rows[0];if(!current?.active||current.password_hash!==a.password_hash||current.mfa_secret_encrypted!==a.mfa_secret_encrypted)throw fail(401,'account changed');if(requireMfa){const used=await db.query('UPDATE irbiam_identity.account SET mfa_last_step=$1 WHERE id=$2 AND active AND mfa_secret_encrypted=$3 AND (mfa_last_step IS NULL OR mfa_last_step<$1)',[step,a.id,a.mfa_secret_encrypted]);if(used.rowCount!==1)throw fail(401,'MFA code already used or account changed');}if(old)await db.query('DELETE FROM irbiam_identity.session WHERE token_hash=$1',[tokenHash(old)]);
  await db.query("INSERT INTO irbiam_identity.session(token_hash,account_id,expires_at) VALUES($1,$2,now()+interval '30 minutes')",[tokenHash(t),a.id]);await db.query('COMMIT');}catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}return send(res,200,{ok:true},{'set-cookie':cookie(t,1800)});
 }
 const a=await authenticate(req);
 if(method==='POST'&&path==='/api/logout'){await authPool.query('DELETE FROM irbiam_identity.session WHERE token_hash=$1',[tokenHash(cookieToken(req.headers.cookie))]);return send(res,200,{ok:true},{'set-cookie':cookie('',0)});}
 if(method==='GET'&&path==='/api/my-sessions'){const current=tokenHash(cookieToken(req.headers.cookie));const rows=(await authPool.query("SELECT id,created_at,expires_at,(token_hash=$2) AS current FROM irbiam_identity.session WHERE account_id=$1 AND expires_at>now() ORDER BY created_at DESC LIMIT 100",[a.id,current])).rows;return send(res,200,rows);}
 if(method==='POST'&&(path==='/api/my-sessions/revoke-others'||/^\/api\/my-sessions\/[^/]+\/revoke$/.test(path))){
 const current=tokenHash(cookieToken(req.headers.cookie)),all=path.endsWith('/revoke-others'),target=all?null:id(path.split('/')[3]);const db=await authPool.connect();
 try{await db.query('BEGIN');
 const lock=(await db.query('SELECT id FROM irbiam_identity.account WHERE id=$1 AND active FOR UPDATE',[a.id])).rows[0];if(!lock)throw fail(401,'account unavailable');
 const valid=(await db.query('SELECT id FROM irbiam_identity.session WHERE account_id=$1 AND token_hash=$2 AND expires_at>now()',[a.id,current])).rows[0];if(!valid)throw fail(401,'session expired');
 const result=all?await db.query('DELETE FROM irbiam_identity.session WHERE account_id=$1 AND token_hash<>$2 AND expires_at>now()',[a.id,current]):await db.query('DELETE FROM irbiam_identity.session WHERE account_id=$1 AND id=$2 AND expires_at>now()',[a.id,target]);
 if(!all&&result.rowCount!==1)throw fail(404,'session unavailable');
 await db.query('INSERT INTO irbiam_identity.session_audit(account_id,action,target_session_id,affected_count) VALUES($1,$2,$3,$4)',[a.id,all?'OTHER_SESSIONS_REVOKED':'SESSION_REVOKED',target,result.rowCount]);
 await db.query('COMMIT');return send(res,200,{revoked:result.rowCount,currentRevoked:!all&&target===valid.id},!all&&target===valid.id?{'set-cookie':cookie('',0)}:{});
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}}
 if(method==='GET'&&path==='/api/me')return send(res,200,{username:a.username,role:a.role,entity_id:a.entity_id,pages:authorizedPages(a.role),landing_page:landingPage(a.role)});
 if(method==='GET'&&path==='/api/dashboard'){requireAction(a,'read');return send(res,200,await tx(a,async c=>(await c.query("SELECT (SELECT count(*) FROM irbiam.auditable_unit)::int AS auditable_units,(SELECT count(*) FROM irbiam.risk)::int AS risks,(SELECT count(*) FROM irbiam.risk_event)::int AS events,(SELECT count(*) FROM irbiam.risk_event WHERE status='DRAFT')::int AS pending_validation,(SELECT count(*) FROM irbiam.gl_reconciliation WHERE status='Unreconciled')::int AS gl_exceptions")).rows[0]));}
 const master=path.match(/^\/api\/master\/([a-z_]+)$/)?.[1];
 if(master&&Object.hasOwn(masters,master)){
  if(method==='GET'){requireAction(a,'read');return send(res,200,await tx(a,async c=>(await c.query('SELECT * FROM irbiam.'+master+' ORDER BY code LIMIT 200')).rows));}
  if(method==='POST'){requireAction(a,'master:create');const b=await body(req),p=masters[master].parent;return send(res,201,await tx(a,async c=>{const args=[a.entity_id,str(b.code,64),str(b.name)];if(p)args.push(id(b[p]));const sql='INSERT INTO irbiam.'+master+'(entity_id,code,name'+(p?','+p:'')+') VALUES($1,$2,$3'+(p?',$4':'')+') RETURNING *';const r=(await c.query(sql,args)).rows[0];await log(c,a,'CREATE_'+master,r.id);return r;}));}
 }
 if(method==='GET'&&path==='/api/events'){requireAction(a,'read');return send(res,200,await tx(a,async c=>(await c.query('SELECT * FROM irbiam.risk_event ORDER BY occurred_at DESC,id LIMIT 200')).rows));}
 if(method==='POST'&&path==='/api/events'){requireAction(a,'event:create');const b=await body(req);if(!['LOSS','NEAR_MISS','NON_LOSS'].includes(b.event_type))throw fail(400,'invalid event type');const args=[a.entity_id,str(b.code,64),id(b.risk_id),b.event_type,date(b.occurred_at),amount(b.gross_idr),amount(b.potential_idr),a.id];return send(res,201,await tx(a,async c=>{const r=(await c.query('INSERT INTO irbiam.risk_event(entity_id,code,risk_id,event_type,occurred_at,reported_at,gross_idr,potential_idr,maker_id) VALUES($1,$2,$3,$4,$5,now(),$6,$7,$8) RETURNING *',args)).rows[0];await log(c,a,'EVENT_CREATED',r.id);return r;}));}
 const event=path.match(/^\/api\/events\/([^/]+)\/validate$/)?.[1];
 if(method==='POST'&&event){requireAction(a,'event:validate');return send(res,200,await tx(a,async c=>{const r=(await c.query("UPDATE irbiam.risk_event SET status='VALIDATED',validator_id=$1,validated_at=now() WHERE entity_id=$2 AND id=$3 AND status='DRAFT' AND maker_id<>$1 RETURNING *",[a.id,a.entity_id,id(event)])).rows[0];if(!r)throw fail(409,'event unavailable or self-validation rejected');await log(c,a,'EVENT_VALIDATED',r.id);return r;}));}
 if(method==='POST'&&path==='/api/reconciliation'){requireAction(a,'gl:create');const b=await body(req);return send(res,201,await tx(a,async c=>{const e=(await c.query("SELECT id,gross_idr FROM irbiam.risk_event WHERE id=$1 AND status='VALIDATED' AND event_type='LOSS'",[id(b.event_id)])).rows[0];if(!e)throw fail(409,'validated loss required');const r=(await c.query('INSERT INTO irbiam.gl_reconciliation(entity_id,event_id,gl_reference,booked_idr,registered_idr) VALUES($1,$2,$3,$4,$5) RETURNING *',[a.entity_id,e.id,str(b.gl_reference,100),amount(b.booked_idr),e.gross_idr])).rows[0];await log(c,a,'GL_RECONCILED_OR_EXCEPTION',r.id);return r;}));}
 if(method==='GET'&&path==='/api/reconciliation'){requireAction(a,'read');return send(res,200,await tx(a,async c=>(await c.query('SELECT * FROM irbiam.gl_reconciliation ORDER BY created_at DESC LIMIT 200')).rows));}
 if(method==='GET'&&path==='/api/recovery'){requireAction(a,'read');return send(res,200,await tx(a,async c=>(await c.query('SELECT * FROM irbiam.recovery ORDER BY created_at DESC LIMIT 200')).rows));}
 if(method==='POST'&&path==='/api/recovery'){requireAction(a,'recovery:create');const b=await body(req);return send(res,201,await tx(a,async c=>{const r=(await c.query('INSERT INTO irbiam.recovery(entity_id,event_id,reference,amount_idr,maker_id) VALUES($1,$2,$3,$4,$5) RETURNING *',[a.entity_id,id(b.event_id),str(b.reference,100),amount(b.amount_idr),a.id])).rows[0];await log(c,a,'RECOVERY_CREATED',r.id);return r;}));}
 const recoveryId=path.match(/^\/api\/recovery\/([^/]+)\/approve$/)?.[1];
 if(method==='POST'&&recoveryId){requireAction(a,'recovery:approve');return send(res,200,await tx(a,async c=>{const r=(await c.query("UPDATE irbiam.recovery SET status='APPROVED',checker_id=$1,approved_at=now() WHERE entity_id=$2 AND id=$3 AND status='DRAFT' AND maker_id<>$1 RETURNING *",[a.id,a.entity_id,id(recoveryId)])).rows[0];if(!r)throw fail(409,'recovery unavailable or self-approval rejected');await log(c,a,'RECOVERY_APPROVED',r.id);return r;}));}
 if(method==='GET'&&path==='/api/loss-summary'){requireAction(a,'read');return send(res,200,await tx(a,async c=>(await c.query("SELECT e.id,e.code,e.gross_idr,coalesce(r.total,0)::numeric AS recovery_idr,(e.gross_idr-coalesce(r.total,0))::numeric AS net_idr FROM irbiam.risk_event e LEFT JOIN (SELECT entity_id,event_id,sum(amount_idr) total FROM irbiam.recovery WHERE status='APPROVED' GROUP BY entity_id,event_id) r ON r.entity_id=e.entity_id AND r.event_id=e.id WHERE e.status='VALIDATED' AND e.event_type='LOSS' ORDER BY e.code LIMIT 200")).rows));}
 if(method==='GET'&&path==='/api/methodology'){requireAction(a,'read');return send(res,200,await tx(a,async c=>(await c.query('SELECT * FROM irbiam.methodology_version ORDER BY version LIMIT 200')).rows));}
 if(method==='POST'&&path==='/api/methodology'){requireAction(a,'methodology:create');const b=await body(req);const version=str(b.version,64),m=b.parameters;if(!m||typeof m!=='object'||Array.isArray(m))throw fail(400,'parameter object required');const params={version,inherent:m.inherent,control:m.control,priority:m.priority,cefCap:m.cefCap,timeWindowMonths:m.timeWindowMonths,priorityThresholds:m.priorityThresholds,residualThresholds:m.residualThresholds,mandatoryMinimum:m.mandatoryMinimum};try{assess({inherent:Array(9).fill(3),control:Array(9).fill(3),priority:[0,0,0,0,0],mandatory:true,material:false},params);}catch{throw fail(400,'invalid methodology parameters');}return send(res,201,await tx(a,async c=>{const r=(await c.query('INSERT INTO irbiam.methodology_version(entity_id,version,parameters,maker_id) VALUES($1,$2,$3,$4) RETURNING *',[a.entity_id,version,JSON.stringify(params),a.id])).rows[0];await log(c,a,'METHODOLOGY_CREATED',r.id);return r;}));}
 const methodId=path.match(/^\/api\/methodology\/([^/]+)\/approve$/)?.[1];
 if(method==='POST'&&methodId){requireAction(a,'methodology:approve');return send(res,200,await tx(a,async c=>{const r=(await c.query("UPDATE irbiam.methodology_version SET status='APPROVED',checker_id=$1,approved_at=now() WHERE entity_id=$2 AND id=$3 AND status='DRAFT' AND maker_id<>$1 RETURNING *",[a.id,a.entity_id,id(methodId)])).rows[0];if(!r)throw fail(409,'methodology unavailable or self-approval rejected');await log(c,a,'METHODOLOGY_APPROVED',r.id);return r;}));}
 const preview=path.match(/^\/api\/assessment-evidence\/([^/]+)\/(\d{4})$/);
 if(method==='GET'&&preview){requireAction(a,'assessment:create');const year=Number(preview[2]);if(year<2000||year>2200)throw fail(400,'invalid plan year');return send(res,200,await tx(a,async c=>{const e=await loadEvidence(c,id(preview[1]),year);if(!e)throw fail(404,'AU not found');return e;}));}
 if(method==='GET'&&path==='/api/assessments'){requireAction(a,'read');return send(res,200,await tx(a,async c=>(await c.query('SELECT * FROM irbiam.assessment ORDER BY created_at DESC LIMIT 200')).rows));}
 if(method==='POST'&&path==='/api/assessments'){requireAction(a,'assessment:create');const b=await body(req);return send(res,201,await tx(a,async c=>{const m=(await c.query("SELECT * FROM irbiam.methodology_version WHERE id=$1 AND status='APPROVED'",[id(b.methodology_id)])).rows[0];if(!m)throw fail(409,'approved methodology required');const inputs=b.inputs;if(!inputs||typeof inputs!=='object'||Array.isArray(inputs))throw fail(400,'assessment inputs required');let clean={inherent:inputs.inherent,control:inputs.control,priority:inputs.priority,mandatory:inputs.mandatory,material:inputs.material};if(b.mode==='EVIDENCE'){if(!Number.isInteger(b.plan_year)||b.plan_year<2000||b.plan_year>2200)throw fail(400,'invalid plan year');const ev=await loadEvidence(c,id(b.au_id),b.plan_year);if(!ev)throw fail(404,'AU not found');if(ev.missing.length)throw fail(409,'missing evidence: '+ev.missing.join(', '));try{clean=applyEvidence(clean,ev,b.completeness_attestation);}catch{throw fail(400,'invalid evidence input or completeness attestation');}}else if(b.mode!==undefined&&b.mode!=='MANUAL')throw fail(400,'invalid assessment mode');let results;try{results=assess(clean,m.parameters);}catch{throw fail(400,'invalid or incomplete assessment input');}const r=(await c.query('INSERT INTO irbiam.assessment(entity_id,au_id,methodology_id,inputs,results,rationale,evidence_ref,maker_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[a.entity_id,id(b.au_id),m.id,JSON.stringify(clean),JSON.stringify(results),str(b.rationale,2000),str(b.evidence_ref,300),a.id])).rows[0];await log(c,a,'ASSESSMENT_CREATED',r.id);return r;}));}
 const assessmentId=path.match(/^\/api\/assessments\/([^/]+)\/approve$/)?.[1];
 if(method==='POST'&&assessmentId){requireAction(a,'assessment:approve');return send(res,200,await tx(a,async c=>{const r=(await c.query("UPDATE irbiam.assessment SET status='APPROVED',checker_id=$1,approved_at=now() WHERE entity_id=$2 AND id=$3 AND status='DRAFT' AND maker_id<>$1 RETURNING *",[a.id,a.entity_id,id(assessmentId)])).rows[0];if(!r)throw fail(409,'assessment unavailable or self-approval rejected');await log(c,a,'ASSESSMENT_APPROVED',r.id);return r;}));}
 if(method==='GET'&&path==='/api/plans'){requireAction(a,'read');return send(res,200,await tx(a,async c=>(await c.query('SELECT * FROM irbiam.audit_plan ORDER BY plan_year DESC,version DESC LIMIT 200')).rows));}
 const planId=path.match(/^\/api\/plans\/([^/]+)(?:\/(approve))?$/);
 if(method==='GET'&&planId&&!planId[2]){requireAction(a,'read');return send(res,200,await tx(a,async c=>{const p=(await c.query('SELECT * FROM irbiam.audit_plan WHERE id=$1',[id(planId[1])])).rows[0];if(!p)throw fail(404,'plan not found');const items=(await c.query('SELECT i.*,u.code,u.name FROM irbiam.audit_plan_item i JOIN irbiam.auditable_unit u ON u.entity_id=i.entity_id AND u.id=i.au_id WHERE i.plan_id=$1 ORDER BY rank',[p.id])).rows;return {...p,items};}));}
 if(method==='POST'&&path==='/api/plans'){requireAction(a,'plan:create');const b=await body(req);if(!Number.isInteger(b.year)||b.year<2000||b.year>2200||!Number.isInteger(b.version)||b.version<1||!Array.isArray(b.items)||b.items.length<1||b.items.length>200)throw fail(400,'invalid year, version or items');const ci=b.capacity;let available;try{available=Math.floor(capacity(ci).planned*100)/100;}catch{throw fail(400,'invalid capacity');}return send(res,201,await tx(a,async c=>{
 const universe=(await c.query('SELECT id FROM irbiam.auditable_unit')).rows;if(universe.length!==b.items.length)throw fail(409,'every auditable unit must be assessed');
 const obligations=new Set((await c.query("SELECT DISTINCT au_id FROM irbiam.mandatory_audit WHERE status='APPROVED' AND extract(year FROM due_date)<=$1",[b.year])).rows.map(r=>r.au_id));
 const items=[],seen=new Set();
 for(const item of b.items){if(typeof item.due!=='boolean'||typeof item.hours!=='number'||!Number.isFinite(item.hours)||item.hours<=0||item.hours>1e7||Math.abs(item.hours*100-Math.round(item.hours*100))>1e-6)throw fail(400,'invalid due or hours');const x=(await c.query("SELECT id,au_id,inputs,results FROM irbiam.assessment WHERE id=$1 AND status='APPROVED'",[id(item.assessment_id)])).rows[0];if(!x||seen.has(x.au_id))throw fail(409,'approved unique AU assessment required');if(obligations.has(x.au_id)&&!x.inputs.mandatory)throw fail(409,'mandatory register requires updated assessment');seen.add(x.au_id);items.push({id:x.au_id,assessment_id:x.id,mandatory:x.inputs.mandatory,due:item.due,hours:Math.round(item.hours*100),category:x.results.category,priority:x.results.priority});}
 if(universe.some(u=>!seen.has(u.id)))throw fail(409,'incomplete universe');
 const result=plan(items,Math.round(available*100));const p=(await c.query('INSERT INTO irbiam.audit_plan(entity_id,plan_year,version,available_hours,mandatory_hours,planned_hours,capacity_input,rationale,maker_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',[a.entity_id,b.year,b.version,available,result.mandatoryHours/100,result.used/100,JSON.stringify(ci),str(b.rationale,2000),a.id])).rows[0];
 for(const [i,row] of result.rows.entries())await c.query('INSERT INTO irbiam.audit_plan_item(entity_id,plan_id,au_id,assessment_id,rank,mandatory,due,hours,disposition) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[a.entity_id,p.id,row.id,row.assessment_id,i+1,row.mandatory,row.due,row.hours/100,row.status]);
 await log(c,a,'PLAN_CREATED',p.id);return {...p,items:result.rows.map(r=>({...r,hours:r.hours/100}))};}));}
 if(method==='POST'&&planId?.[2]){requireAction(a,'plan:approve');return send(res,200,await tx(a,async c=>{const r=(await c.query("UPDATE irbiam.audit_plan SET status='APPROVED',checker_id=$1,approved_at=now() WHERE entity_id=$2 AND id=$3 AND status='DRAFT' AND NOT approval_blocked AND maker_id<>$1 RETURNING *",[a.id,a.entity_id,id(planId[1])])).rows[0];if(!r)throw fail(409,'plan unavailable or approval blocked');await log(c,a,'PLAN_APPROVED',r.id);return r;}));}
 const executive=await executiveRoute({method,path,a,tx,fail,requireAction});if(executive)return send(res,...executive);
 const dynamic=await dynamicRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log});if(dynamic)return send(res,...dynamic);
 const execution=await executionRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log});if(execution)return send(res,...execution);
 const intelligence=await intelligenceRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log});if(intelligence)return send(res,...intelligence);
 const governance=await governanceRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log});if(governance)return send(res,...governance);
 const readiness=await readinessRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log});if(readiness)return send(res,...readiness);
 const mandatory=await mandatoryRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log});if(mandatory)return send(res,...mandatory);
 const feedback=await feedbackRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log});if(feedback)return send(res,...feedback);
 const profile=await profileRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log});if(profile)return send(res,...profile);
 const red=await redGovernanceRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log});if(red)return send(res,...red);
 const forward=await forwardRiskRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log});if(forward)return send(res,...forward);
 const resources=await resourceRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log});if(resources)return send(res,...resources);
 const sampling=await samplingRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log});if(sampling)return send(res,...sampling);
 const quality=await qualityRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log});if(quality)return send(res,...quality);
 const timesheet=await timesheetRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log});if(timesheet)return send(res,...timesheet);
 const special=await specialAuditRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log});if(special)return send(res,...special);
 const monitoring=await monitoringRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log});if(monitoring)return send(res,...monitoring);
 const changeIntelligence=await changeIntelligenceRoute({method,path,a,tx,body,req,id,str,fail,requireAction,log});if(changeIntelligence)return send(res,...changeIntelligence);
 if(method==='GET'&&path==='/api/special-audit-log'){requireAction(a,'special:read');return send(res,200,await tx(a,async c=>(await c.query("SELECT l.* FROM irbiam.activity_log l WHERE left(l.action,8)='SPECIAL_' AND EXISTS (SELECT 1 FROM irbiam.special_case s WHERE s.entity_id=l.entity_id AND (s.id=l.object_id OR EXISTS(SELECT 1 FROM irbiam.special_evidence e WHERE e.entity_id=s.entity_id AND e.case_id=s.id AND e.id=l.object_id)) AND ($1::boolean OR (s.lead_id=$2 AND s.status<>'DRAFT'))) ORDER BY l.created_at DESC,l.id LIMIT 200",[a.role!=='AUDITOR',a.id])).rows));}
 if(method==='GET'&&path==='/api/audit-log'){requireAction(a,'auditlog:read');return send(res,200,await tx(a,async c=>(await c.query("SELECT * FROM irbiam.activity_log WHERE left(action,8)<>'SPECIAL_' ORDER BY created_at DESC,id LIMIT 200")).rows));}
 throw fail(404,'not found');
 }catch(e){const status=e.status||(['23503','23505','23514','22007','22008','22003'].includes(e.code)?409:500);if(status===500)console.error('request failed',e.code||e.name);if(!res.headersSent)send(res,status,{error:status===500?'internal error':e.status?e.message:'data constraint violation'});else res.end();}});
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 const config=deploymentConfig(process.env);
 const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:10,connectionTimeoutMillis:5000,statement_timeout:10000}),authPool=new pg.Pool({connectionString:process.env.AUTH_DATABASE_URL,max:5,connectionTimeoutMillis:5000,statement_timeout:10000});
 try{
 pool.on('error',()=>console.error('business database idle connection failed'));authPool.on('error',()=>console.error('authentication database idle connection failed'));
 const server=await createApp({pool,authPool,origin:config.origin,secure:true});
 if(!await checkDatabaseReadiness(pool,authPool)||!await migrationReadiness(pool,authPool,await migrationManifest()))throw Error('required database schema or migration ledger unavailable');
 server.requestTimeout=30000;server.headersTimeout=10000;server.keepAliveTimeout=5000;
 let stopping=false;const stop=()=>{if(stopping)return;stopping=true;const deadline=setTimeout(()=>process.exit(1),15000);deadline.unref();server.close(async()=>{try{await Promise.all([pool.end(),authPool.end()]);clearTimeout(deadline);process.exitCode=0;}catch{process.exitCode=1;}});};process.once('SIGTERM',stop);process.once('SIGINT',stop);
 server.on('error',()=>{console.error('server startup/listener failed');process.exit(1);});
 server.listen(config.port,config.host,()=>console.log('IRBIAMS listening'));
 }catch{await Promise.allSettled([pool.end(),authPool.end()]);console.error('IRBIAMS startup preflight failed');process.exitCode=1;}
}
