// Bounded CI baseline, not production capacity certification.
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import pg from 'pg';
import {createApp} from '../src/server.mjs';
process.env.NODE_ENV='test';
const e=process.env,origin='http://127.0.0.1:18766';
if(e.LOAD_TEST_CONFIRM!=='DISPOSABLE_SYNTHETIC_CI'||!e.DEMO_PASSWORD)throw Error('CI confirmation required');
for(const name of ['TEST_APP_DATABASE_URL','TEST_AUTH_DATABASE_URL']){const u=new URL(e[name]);if(!['localhost','127.0.0.1'].includes(u.hostname)||u.pathname!=='/irbiam_test')throw Error('local disposable database required');}
const pool=new pg.Pool({connectionString:e.TEST_APP_DATABASE_URL,max:10,connectionTimeoutMillis:5000,statement_timeout:10000}),authPool=new pg.Pool({connectionString:e.TEST_AUTH_DATABASE_URL,max:5,connectionTimeoutMillis:5000,statement_timeout:10000});let server;
const latencies={},paths=['/api/executive-dashboard/2026','/api/events','/api/plans','/api/findings','/api/dashboard'];
try{
 server=await createApp({pool,authPool,origin,secure:false});await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(18766,'127.0.0.1',resolve);});
 const login=await fetch(origin+'/api/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({username:'demo_cae',password:e.DEMO_PASSWORD})});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0];await login.json();
 async function get(path,record=true){const start=performance.now();const res=await fetch(origin+path,{headers:{cookie},signal:AbortSignal.timeout(10000)});const d=await res.json();assert.equal(res.status,200,path);if(path.includes('executive')){assert.equal(d.universe.units,60);assert.equal(d.plan.planned,30);assert.equal(d.entity_lifetime_loss.net_idr,'1882500000');}else if(path==='/api/findings')assert.equal(d.length,150);else if(path==='/api/events')assert.equal(d.length,200);else if(path==='/api/plans')assert.equal(d.length,1);else assert.equal(d.auditable_units,60);if(record)(latencies[path]??=[]).push(performance.now()-start);}
 for(const path of paths)await get(path,false);
 const start=performance.now();await Promise.all(Array.from({length:20},(_,worker)=> (async()=>{for(let i=0;i<20;i++)await get(paths[(i+worker)%paths.length]);})()));
 const elapsed=performance.now()-start,metrics=Object.fromEntries(Object.entries(latencies).map(([path,values])=>{values.sort((a,b)=>a-b);return [path,{requests:values.length,p50_ms:Math.round(values[Math.ceil(values.length*.5)-1]),p95_ms:Math.round(values[Math.ceil(values.length*.95)-1]),max_ms:Math.round(values.at(-1))}];}));
 const report={requests:400,concurrency:20,errors:0,elapsed_ms:Math.round(elapsed),requests_per_second:Math.round(400000/elapsed),metrics,scope:'synthetic local CI read-only workload; no production SLA'};
 console.log('LOAD_EVIDENCE '+JSON.stringify(report));for(const x of Object.values(metrics)){assert.equal(x.requests,80);assert.ok(x.p95_ms<=2000,'CI p95 budget exceeded');}
}finally{if(server)await new Promise(r=>server.close(r));await Promise.all([pool.end(),authPool.end()]);}
