import test from 'node:test';import assert from 'node:assert/strict';import pg from 'pg';import {createApp} from '../src/server.mjs';import {hashPassword} from '../src/identity.mjs';
process.env.NODE_ENV='test';
test('actual PostgreSQL HTTP workflow, negative RBAC and tenant separation',async()=>{
 const admin=new pg.Pool({connectionString:process.env.TEST_ADMIN_DATABASE_URL});const pool=new pg.Pool({connectionString:process.env.TEST_APP_DATABASE_URL});const server=await createApp({pool,origin:'http://test.local',secure:false});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const pw='synthetic-ci-password-only',e1='10000000-0000-4000-8000-000000000001',e2='10000000-0000-4000-8000-000000000002';
 async function req(path,method='GET',data,cookie,origin='http://test.local'){const r=await fetch(base+path,{method,headers:{origin,...(cookie?{cookie}:{}),...(data!==undefined?{'content-type':'application/json'}:{})},body:data===undefined?undefined:JSON.stringify(data)});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
 try{
  await admin.query('INSERT INTO irbiam.entity(id,code,name) VALUES($1,$2,$3),($4,$5,$6)',[e1,'CI-A','Synthetic A',e2,'CI-B','Synthetic B']);
  const hash=await hashPassword(pw);
  for(const [name,role,entity] of [['master','MASTER_ADMIN',e1],['reporter','RISK_REPORTER',e1],['validator','RISK_VALIDATOR',e1],['accounting','ACCOUNTING',e1],['checker','ACCOUNTING_REVIEWER',e1],['auditor','AUDITOR',e1],['other','VIEWER',e2]])await admin.query('INSERT INTO irbiam_identity.account(entity_id,username,password_hash,role) VALUES($1,$2,$3,$4)',[entity,name,hash,role]);
  assert.equal((await req('/api/events')).status,401);
  assert.equal((await req('/api/login','POST',{username:'master',password:pw},null,'http://wrong')).status,403);
  const login=async username=>{const r=await req('/api/login','POST',{username,password:pw});assert.equal(r.status,200);return r.cookie;};
  const m=await login('master'),p=await login('reporter'),v=await login('validator'),g=await login('accounting'),a=await login('auditor'),o=await login('other'),k=await login('checker');
  const create=async(path,data,cookie)=>{const r=await req('/api/'+path,'POST',data,cookie);assert.equal(r.status,201,JSON.stringify(r.body));return r.body;};
  const org=await create('master/organization_unit',{code:'O1',name:'Org'},m);
  const au=await create('master/auditable_unit',{code:'AU1',name:'Unit',org_id:org.id},m);
  const risk=await create('master/risk',{code:'R1',name:'Risk',au_id:au.id},m);
  await create('master/control',{code:'C1',name:'Control',risk_id:risk.id},m);
  assert.equal((await req('/api/master/risk','POST',{code:'NO',name:'No',au_id:au.id},p)).status,403);
  const evt=await create('events',{code:'EV1',risk_id:risk.id,event_type:'LOSS',occurred_at:'2025-01-01T00:00:00Z',gross_idr:'100',potential_idr:'0'},p);
  assert.equal(evt.status,'DRAFT');
  assert.equal((await req('/api/events/'+evt.id+'/validate','POST',{},p)).status,403);
  assert.equal((await req('/api/reconciliation','POST',{event_id:evt.id,gl_reference:'GL1',booked_idr:'99'},g)).status,409);
  assert.equal((await req('/api/events/'+evt.id+'/validate','POST',{},v)).body.status,'VALIDATED');
  assert.equal((await req('/api/events/'+evt.id+'/validate','POST',{},v)).status,409);
  const gl=await create('reconciliation',{event_id:evt.id,gl_reference:'GL1',booked_idr:'99'},g);assert.equal(gl.status,'Unreconciled');
  assert.equal((await req('/api/dashboard','GET',undefined,a)).body.gl_exceptions,1);
  assert.equal((await req('/api/events','GET',undefined,o)).body.length,0);
  assert.equal((await req('/api/audit-log','GET',undefined,a)).body.length,7);
  assert.equal((await req('/api/audit-log','GET',undefined,p)).status,403);
  const rec=await create('recovery',{event_id:evt.id,reference:'REC1',amount_idr:'40'},g);
  assert.equal((await req('/api/recovery/'+rec.id+'/approve','POST',{},g)).status,403);
  assert.equal((await req('/api/loss-summary','GET',undefined,a)).body[0].net_idr,'100');
  assert.equal((await req('/api/recovery/'+rec.id+'/approve','POST',{},k)).body.status,'APPROVED');
  const excessive=await create('recovery',{event_id:evt.id,reference:'REC2',amount_idr:'61'},g);
  assert.equal((await req('/api/recovery/'+excessive.id+'/approve','POST',{},k)).status,409);
  assert.equal((await req('/api/loss-summary','GET',undefined,a)).body[0].net_idr,'60');
  assert.equal((await req('/api/recovery','GET',undefined,o)).body.length,0);
  assert.equal((await req('/api/recovery/'+rec.id+'/approve','POST',{},k)).status,409);
  assert.equal((await req('/api/logout','POST',{},a)).status,200);
  assert.equal((await req('/api/me','GET',undefined,a)).status,401);
 }finally{await new Promise(r=>server.close(r));await pool.end();await admin.end();}
});
