import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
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
export async function createApp({pool,origin,secure=true}){
 if(!pool||!origin||(!secure&&process.env.NODE_ENV!=='test')||(secure&&!origin.startsWith('https://')))throw new Error('HTTPS origin required except in tests');
 const dummy=await hashPassword(newToken());
 const limiter=new Map();const maxAttempts=8;
 async function authenticate(req){const t=cookieToken(req.headers.cookie);if(!t)throw fail(401,'authentication required');const r=await pool.query("SELECT a.id,a.entity_id,a.username,a.role FROM irbiam_identity.session s JOIN irbiam_identity.account a ON a.id=s.account_id WHERE s.token_hash=$1 AND s.expires_at>now() AND a.active",[tokenHash(t)]);if(!r.rowCount)throw fail(401,'session expired');return r.rows[0];}
 async function tx(actor,fn){const c=await pool.connect();try{await c.query('BEGIN');await c.query("SELECT set_config('irbiam.entity_id',$1,true)",[actor.entity_id]);const out=await fn(c);await c.query('COMMIT');return out;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
 function requireAction(actor,action){if(!allowed(actor.role,action))throw fail(403,'permission denied');}
 async function log(c,a,action,object){await c.query('INSERT INTO irbiam.activity_log(entity_id,actor_id,action,object_id) VALUES($1,$2,$3,$4)',[a.entity_id,a.id,action,object]);}
 const cookie=(v,age)=>'irbiam_session='+v+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+age+(secure?'; Secure':'');
 return http.createServer(async(req,res)=>{try{
 const path=new URL(req.url,'http://localhost').pathname,method=req.method;
 if(method==='GET'&&['/','/app.js','/style.css'].includes(path)){const f=path==='/'?'index.html':path.slice(1);const content=await readFile(new URL('../public/'+f,import.meta.url),'utf8');return send(res,200,content,{'content-type':f.endsWith('.html')?'text/html; charset=utf-8':f.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8'});}
 if(method==='GET'&&path==='/health')return send(res,200,{status:'alive'});
 if(!path.startsWith('/api/'))throw fail(404,'not found');
 if(method!=='GET'&&req.headers.origin!==origin)throw fail(403,'origin rejected');
 if(method==='POST'&&path==='/api/login'){
  const b=await body(req);const user=str(b.username,100).toLowerCase();if(typeof b.password!=='string'||b.password.length>128)throw fail(400,'invalid credentials');
  const key=req.socket.remoteAddress||'unknown';const now=Date.now();for(const [k,v] of limiter)if(v.until<now)limiter.delete(k);
  const state=limiter.get(key)||{n:0,until:now+60000};if(state.n>=maxAttempts)throw fail(429,'try later');if(limiter.size>=10000&&!limiter.has(key))throw fail(429,'try later');state.n++;limiter.set(key,state);
  const r=await pool.query('SELECT id,password_hash,active FROM irbiam_identity.account WHERE username=$1',[user]);const a=r.rows[0];const valid=await verifyPassword(b.password,a?.password_hash||dummy);if(!valid||!a?.active)throw fail(401,'invalid credentials');
  const t=newToken();const old=cookieToken(req.headers.cookie);if(old)await pool.query('DELETE FROM irbiam_identity.session WHERE token_hash=$1',[tokenHash(old)]);
  await pool.query("INSERT INTO irbiam_identity.session(token_hash,account_id,expires_at) VALUES($1,$2,now()+interval '30 minutes')",[tokenHash(t),a.id]);return send(res,200,{ok:true},{'set-cookie':cookie(t,1800)});
 }
 const a=await authenticate(req);
 if(method==='POST'&&path==='/api/logout'){await pool.query('DELETE FROM irbiam_identity.session WHERE token_hash=$1',[tokenHash(cookieToken(req.headers.cookie))]);return send(res,200,{ok:true},{'set-cookie':cookie('',0)});}
 if(method==='GET'&&path==='/api/me')return send(res,200,{username:a.username,role:a.role,entity_id:a.entity_id});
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
 if(method==='GET'&&path==='/api/audit-log'){requireAction(a,'auditlog:read');return send(res,200,await tx(a,async c=>(await c.query('SELECT * FROM irbiam.activity_log ORDER BY created_at DESC LIMIT 200')).rows));}
 throw fail(404,'not found');
 }catch(e){const status=e.status||(['23503','23505','23514','22007','22008','22003'].includes(e.code)?409:500);if(status===500)console.error('request failed',e.code||e.name);if(!res.headersSent)send(res,status,{error:status===500?'internal error':e.status?e.message:'data constraint violation'});else res.end();}});
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:10});const server=await createApp({pool,origin:process.env.APP_ORIGIN,secure:true});server.listen(Number(process.env.PORT||3000),'127.0.0.1');}
