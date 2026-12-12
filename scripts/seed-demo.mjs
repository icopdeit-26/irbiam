import pg from 'pg';import {hashPassword,permissions} from '../src/identity.mjs';
import {createHash} from 'node:crypto';
if(process.env.DEMO_SEED_CONFIRM!=='SYNTHETIC_ONLY'||!process.env.DEMO_DATABASE_URL||!process.env.DEMO_PASSWORD)throw Error('explicit synthetic-only seed configuration and password required');
const pool=new pg.Pool({connectionString:process.env.DEMO_DATABASE_URL});const c=await pool.connect();
const uid=s=>{const h=createHash('sha256').update('irbiam-synthetic-v1:'+s).digest('hex');return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-8'+h.slice(17,20)+'-'+h.slice(20,32);};
const e=uid('entity'),u=(type,n)=>uid(type+':'+n),q=(sql,args)=>c.query(sql,args);
try{
 const hash=await hashPassword(process.env.DEMO_PASSWORD);await q('BEGIN');
 await q("INSERT INTO irbiam.entity(id,code,name) VALUES($1,'DEMO-SYNTHETIC','Synthetic Demo Bank — no real bank data') ON CONFLICT(id) DO NOTHING",[e]);
 const existing=(await q('SELECT code,name FROM irbiam.entity WHERE id=$1',[e])).rows[0];if(existing?.code!=='DEMO-SYNTHETIC'||existing?.name!=='Synthetic Demo Bank — no real bank data')throw Error('demo namespace collision');
 await q("SELECT set_config('irbiam.entity_id',$1,true)",[e]);
 for(const role of Object.keys(permissions))await q('INSERT INTO irbiam_identity.account(id,entity_id,username,password_hash,role) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING',[u('role',role),e,'demo_'+role.toLowerCase(),hash,role]);
 for(let n=1;n<=30;n++)await q('INSERT INTO irbiam.organization_unit(entity_id,id,code,name) VALUES($1,$2,$3,$4) ON CONFLICT(entity_id,id) DO NOTHING',[e,u('org',n),'DEMO-O'+n,'Synthetic organization '+n]);
 for(let n=1;n<=60;n++)await q('INSERT INTO irbiam.auditable_unit(entity_id,id,code,name,org_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(entity_id,id) DO NOTHING',[e,u('au',n),'DEMO-AU'+n,'Synthetic auditable unit '+n,u('org',1+(n-1)%30)]);
 for(let n=1;n<=15;n++)await q('INSERT INTO irbiam.strategic_objective(entity_id,id,code,name,description) VALUES($1,$2,$3,$4,$5) ON CONFLICT(entity_id,id) DO NOTHING',[e,u('so',n),'DEMO-SO'+n,'Synthetic objective '+n,'Fictitious training example']);
 for(let n=1;n<=75;n++){const a=1+(n-1)%60;await q('INSERT INTO irbiam.business_process(entity_id,id,code,name,org_id,au_id) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(entity_id,id) DO NOTHING',[e,u('process',n),'DEMO-P'+n,'Synthetic process '+n,u('org',1+(a-1)%30),u('au',a)]);}
 for(let n=1;n<=200;n++)await q('INSERT INTO irbiam.risk(entity_id,id,code,name,au_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(entity_id,id) DO NOTHING',[e,u('risk',n),'DEMO-R'+n,'Synthetic risk '+n,u('au',1+(n-1)%60)]);
 for(let n=1;n<=350;n++)await q('INSERT INTO irbiam.control(entity_id,id,code,name,risk_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(entity_id,id) DO NOTHING',[e,u('control',n),'DEMO-C'+n,'Synthetic control '+n,u('risk',1+(n-1)%200)]);
 for(let n=1;n<=500;n++){const kind=n<=200?'LOSS':n<=360?'NEAR_MISS':'NON_LOSS';const d=new Date(Date.UTC(2023,11+(n-1)%36,1+(n-1)%27)).toISOString();await q("INSERT INTO irbiam.risk_event(entity_id,id,code,risk_id,event_type,occurred_at,reported_at,gross_idr,potential_idr,maker_id,status,validator_id,validated_at) VALUES($1,$2,$3,$4,$5,$6,$6,$7,$8,$9,'VALIDATED',$10,$6) ON CONFLICT(entity_id,id) DO NOTHING",[e,u('event',n),'DEMO-E'+n,u('risk',1+(n-1)%200),kind,d,kind==='LOSS'?String(n*100000):'0',String(n*250000),u('role','RISK_REPORTER'),u('role','RISK_VALIDATOR')]);}
 for(const [kind,count] of [['RCSA',200],['KRI',100],['KCI',50]])for(let n=1;n<=count;n++){const k=kind==='RCSA';const oid=u(kind,n);await q("INSERT INTO irbiam.risk_observation(entity_id,id,risk_id,kind,metric_code,period_date,actual,amber_limit,red_limit,direction,evidence_ref,maker_id) VALUES($1,$2,$3,$4,$5,'2025-11-01',$6,$7,$8,$9,'SYNTHETIC',$10) ON CONFLICT(entity_id,id) DO NOTHING",[e,oid,u('risk',n),kind,'DEMO-'+kind+n,k?1+(n%5):n%20,k?null:8,k?null:15,k?null:'HIGH_BAD',u('role','RISK_REPORTER')]);await q("UPDATE irbiam.risk_observation SET status='VALIDATED',checker_id=$2,validated_at=now() WHERE id=$1 AND status='DRAFT'",[oid,u('role','RISK_VALIDATOR')]);}
 await q('COMMIT');
 console.log(JSON.stringify({entity:e,syntheticOnly:true,organizations:30,auditableUnits:60,strategicObjectives:15,processes:75,risks:200,controls:350,events:500,rcsa:200,kri:100,kci:50,roleAccounts:Object.keys(permissions).length,usernamePattern:'demo_<lowercase role>'}));
} catch(e){await q('ROLLBACK');throw e;}finally{c.release();await pool.end();}
