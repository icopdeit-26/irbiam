import test from 'node:test';import assert from 'node:assert/strict';import pg from 'pg';import {createApp} from '../src/server.mjs';
process.env.NODE_ENV='test';
test('executive HTTP snapshot agrees with full synthetic fixture and restricts access',async()=>{
 const pool=new pg.Pool({connectionString:process.env.TEST_APP_DATABASE_URL}),authPool=new pg.Pool({connectionString:process.env.TEST_AUTH_DATABASE_URL});
 const server=await createApp({pool,authPool,origin:'http://test.local',secure:false});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const login=async role=>{const r=await fetch(base+'/api/login',{method:'POST',headers:{origin:'http://test.local','content-type':'application/json'},body:JSON.stringify({username:'demo_'+role,password:process.env.DEMO_PASSWORD})});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];};
 const get=async(year,cookie)=>{const r=await fetch(base+'/api/executive-dashboard/'+year,{headers:cookie?{cookie}:{}});return {status:r.status,body:await r.json()};};
 try{
 assert.equal((await get(2026)).status,401);
 const cae=await login('cae'),board=await login('board_reviewer'),viewer=await login('viewer'),auditor=await login('auditor'),committee=await login('audit_committee');
 assert.equal((await get(2026,viewer)).status,403);assert.equal((await get(2026,auditor)).status,403);assert.equal((await get(2026,committee)).status,403);
 const result=await get(2026,cae);assert.equal(result.status,200);const d=result.body;
 assert.deepEqual(d.universe,{units:60,risks:200,controls:350});assert.equal(d.plan.items,60);assert.equal(d.plan.planned,30);assert.equal(d.plan.deferred,10);assert.equal(d.plan.not_due,20);assert.equal(d.plan.mandatory,5);assert.equal(d.plan.mandatory_planned,5);assert.equal(Number(d.plan.planned_hours),15000);assert.equal(d.plan.budget.estimated_idr,'5785000000');
 assert.deepEqual(d.engagements,{open:10,reported:10,closed:10,competency_match:30});
 assert.deepEqual({...d.findings,overdue:0},{draft:20,open:60,submitted:20,closed:50,overdue:0});
 assert.equal(d.entity_lifetime_loss.gross_idr,'2010000000');assert.equal(d.entity_lifetime_loss.recovery_idr,'127500000');assert.equal(d.entity_lifetime_loss.net_idr,'1882500000');assert.equal(d.entity_lifetime_loss.gl_exceptions,20);assert.equal(d.approved_minutes,'3600');
 const b=await get(2026,board);assert.equal(b.status,200);assert.equal(b.body.plan.id,d.plan.id);
 const missing=await get(2099,cae);assert.equal(missing.status,200);assert.equal(missing.body.plan,null);assert.equal(missing.body.engagements.closed,0);assert.equal((await get(1999,cae)).status,400);
 }finally{await new Promise(r=>server.close(r));await pool.end();await authPool.end();}
});
