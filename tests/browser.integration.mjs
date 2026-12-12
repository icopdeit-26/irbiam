// Actual headless Chrome, disposable restored synthetic database only; no extra npm dependencies.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
import {createApp} from '../src/server.mjs';
process.env.NODE_ENV='test';
const env=process.env,origin='http://127.0.0.1:18765';
if(env.BROWSER_TEST_CONFIRM!=='DISPOSABLE_SYNTHETIC_RESTORE'||!env.DEMO_PASSWORD||!env.CHROME_BIN)throw Error('explicit disposable browser configuration required');
for(const name of ['TEST_APP_DATABASE_URL','TEST_AUTH_DATABASE_URL','TEST_ADMIN_DATABASE_URL'])if(new URL(env[name]).pathname!=='/irbiam_restore'||!['localhost','127.0.0.1'].includes(new URL(env[name]).hostname))throw Error('browser tests require local restored CI database');
const pool=new pg.Pool({connectionString:env.TEST_APP_DATABASE_URL}),authPool=new pg.Pool({connectionString:env.TEST_AUTH_DATABASE_URL}),admin=new pg.Pool({connectionString:env.TEST_ADMIN_DATABASE_URL});
const dir=await mkdtemp(join(tmpdir(),'irbiam-chrome-'));let server,chrome,ws,seq=0;const pending=new Map(),exceptions=[];
const deadline=async(fn,label,ms=15000)=>{const end=Date.now()+ms;while(Date.now()<end){if(await fn())return;await sleep(100);}throw Error('timeout: '+label);};
function call(method,params={}){return new Promise((resolve,reject)=>{const id=++seq,t=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method));},15000);pending.set(id,{resolve,reject,t});ws.send(JSON.stringify({id,method,params}));});}
async function evaluate(expression){const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error('browser evaluation failed');return r.result.value;}
const run=(fn,...args)=>evaluate('('+fn.toString()+')('+args.map(x=>JSON.stringify(x)).join(',')+')');
const wait=(fn,label,...args)=>deadline(()=>run(fn,...args),label);
const click=selector=>run(s=>{const el=document.querySelector(s);if(!el)throw Error('missing control');el.click();},selector);
const fill=(selector,value)=>run((s,v)=>{const el=document.querySelector(s);if(!el)throw Error('missing input');el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));},selector,value);
const page=async(name)=>{await run(n=>{const el=document.querySelector('[data-page="'+n+'"]');if(!el||el.hidden)throw Error('menu unavailable');el.closest('details').open=true;el.click();},name);await wait(n=>document.querySelector('[data-page="'+n+'"]').getAttribute('aria-current')==='page','active menu',name);};
const login=async(role)=>{await wait(()=>!document.querySelector('#login').hidden,'login visible');await fill('#loginForm [name=username]','demo_'+role);await fill('#loginPassword',env.DEMO_PASSWORD);await click('#loginForm [type=submit]');await wait(r=>!document.querySelector('#workspace').hidden&&document.querySelector('#identity').textContent.includes('demo_'+r+' · '),'login '+role,role);};
const logout=async()=>{await click('#logout');await wait(()=>!document.querySelector('#login').hidden&&document.querySelector('#workspace').hidden,'logout');assert.equal(await run(()=>document.querySelector('#result').childElementCount),0);};
async function shot(name){const r=await call('Page.captureScreenshot',{format:'png'});await mkdir('browser-evidence',{recursive:true});await writeFile('browser-evidence/'+name+'.png',Buffer.from(r.data,'base64'));}
try{
 const demo=(await admin.query("SELECT count(*)::int n FROM irbiam.entity WHERE code='DEMO-SYNTHETIC'")).rows[0];assert.equal(demo.n,1);
 server=await createApp({pool,authPool,origin,secure:false});await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(18765,'127.0.0.1',resolve);});
 chrome=spawn(env.CHROME_BIN,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+dir,'--window-size=1440,1000','about:blank'],{stdio:'ignore'});
 let port;await deadline(async()=>{try{port=Number((await readFile(join(dir,'DevToolsActivePort'),'utf8')).split('\n')[0]);return port>0;}catch{return false;}},'Chrome launch',20000);
 const targets=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json(),target=targets.find(t=>t.type==='page');assert.ok(target?.webSocketDebuggerUrl);
 ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.t);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}}else if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails.text);});
 await call('Runtime.enable');await call('Page.enable');await call('Page.navigate',{url:origin});
 await wait(()=>document.readyState==='complete'&&!!document.querySelector('#passwordToggle')&&document.querySelector('#loginPassword').type==='password','login rendered');
 // Wait for JS modules to execute, not just HTML parsing.
 await wait(()=>typeof document.querySelector('#passwordToggle').onclick==='function','frontend module initialized');
 await click('#passwordToggle');assert.equal(await run(()=>document.querySelector('#loginPassword').type),'text');await click('#passwordToggle');assert.equal(await run(()=>document.querySelector('#loginPassword').type),'password');console.log('BR-01 PASS password visibility');
 await login('cae');await wait(()=>!!document.querySelector('#form [name=year]'),'year selector');
 await fill('#form [name=year]','2026');await click('#form form button');await wait(()=>document.querySelector('#result').textContent.includes('30 / 60')&&document.querySelector('#result').textContent.includes('1.882.500.000'),'executive KPIs');
 await shot('01-executive-desktop');console.log('BR-02 PASS CAE login and rendered KPIs');
 await fill('#navSearch','risk register');await wait(()=>!document.querySelector('[data-page=risk]').hidden&&document.querySelector('[data-page=plans]').hidden,'navigation filter');await page('risk');await wait(()=>document.querySelectorAll('#result tbody tr').length===20,'first table page');
 await click('.table-pagination button:last-child');assert.match(await run(()=>document.querySelector('.table-pagination span').textContent),/Halaman 2/);
 await fill('.table-toolbar input','DEMO-R200');await wait(()=>document.querySelectorAll('#result tbody tr').length===1&&document.querySelector('#result tbody').textContent.includes('DEMO-R200'),'table search');console.log('BR-03 PASS navigation, pagination and table search');
 await fill('#navSearch','');await page('executive-dashboard');await wait(()=>document.querySelector('#result').textContent.includes('30 / 60'),'dashboard restored');
 await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await click('#menuToggle');assert.equal(await run(()=>document.querySelector('#workspaceNav').hidden),true);assert.ok(await run(()=>document.documentElement.scrollWidth<=window.innerWidth+2));await shot('02-executive-mobile');await click('#menuToggle');await call('Emulation.clearDeviceMetricsOverride');console.log('BR-04 PASS mobile viewport and menu toggle');
 await logout();await login('audit_committee');assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-page]')].filter(b=>b.dataset.authorized==='yes').map(b=>b.dataset.page).sort()),['changes','my-sessions']);await fill('#navSearch','executive');assert.equal(await run(()=>document.querySelector('[data-page=executive-dashboard]').hidden),true);assert.equal(await run(async()=> (await fetch('/api/executive-dashboard/2026')).status),403);console.log('BR-05 PASS committee access restrictions');
 await logout();await login('risk_reporter');await page('events');await wait(()=>document.querySelector('#form select[name=risk_id]')?.options.length>0,'event form');
 await fill('#form [name=code]','BROWSER-CI-EVENT');await fill('#form [name=event_type]','LOSS');await fill('#form [name=occurred_at]',new Date(Date.now()-60000).toISOString());await fill('#form [name=gross_idr]','125000');await fill('#form [name=potential_idr]','250000');await click('#form form button');
 await wait(()=>document.querySelector('#result').textContent.includes('BROWSER-CI-EVENT')&&document.querySelector('#message').textContent==='Transaksi tersimpan','event created');
 const row=(await admin.query("SELECT id,status FROM irbiam.risk_event WHERE code='BROWSER-CI-EVENT'")).rows[0];assert.equal(row.status,'DRAFT');assert.equal(await run(async id=>(await fetch('/api/events/'+id+'/validate',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,row.id),403);console.log('BR-06 PASS reporter submits event and cannot self-validate');
 await logout();await login('risk_validator');await page('events');await wait(id=>[...(document.querySelector('#form select[name=event_id]')?.options||[])].some(o=>o.value===id),'validator form',row.id);await fill('#form [name=event_id]',row.id);await click('#form form button');await wait(()=>document.querySelector('#message').textContent==='Transaksi tersimpan','event validated');
 assert.equal((await admin.query('SELECT status FROM irbiam.risk_event WHERE id=$1',[row.id])).rows[0].status,'VALIDATED');console.log('BR-07 PASS independent validator approval persisted');
 await logout();await login('auditee');await page('findings');
 const openFinding=(await admin.query("SELECT f.id FROM irbiam.finding f JOIN irbiam.engagement g ON g.entity_id=f.entity_id AND g.id=f.engagement_id JOIN irbiam.entity e ON e.id=f.entity_id WHERE e.code='DEMO-SYNTHETIC' AND f.status='OPEN' AND g.status='REPORTED' ORDER BY f.code LIMIT 1")).rows[0];assert.ok(openFinding);
 await wait(id=>[...(document.querySelector('#form select[name=id]')?.options||[])].some(o=>o.value===id),'auditee remediation form',openFinding.id);
 await fill('#form [name=id]',openFinding.id);await fill('#form [name=remediation_ref]','BROWSER-CI-SYNTHETIC-REMEDIATION');await click('#form form button');await wait(()=>document.querySelector('#message').textContent==='Transaksi tersimpan','remediation submitted');assert.equal((await admin.query('SELECT status FROM irbiam.finding WHERE id=$1',[openFinding.id])).rows[0].status,'SUBMITTED');console.log('BR-09 PASS auditee remediation');
 await logout();await login('cae');await page('findings');await wait(id=>[...document.querySelectorAll('#form select[name=id]')].some(s=>[...s.options].some(o=>o.value===id)),'CAE closure form',openFinding.id);
 await run(id=>{const s=[...document.querySelectorAll('#form select[name=id]')].find(s=>[...s.options].some(o=>o.value===id));s.value=id;s.closest('form').querySelector('button').click();},openFinding.id);await wait(()=>document.querySelector('#message').textContent==='Transaksi tersimpan','finding closed');assert.equal((await admin.query('SELECT status FROM irbiam.finding WHERE id=$1',[openFinding.id])).rows[0].status,'CLOSED');console.log('BR-10 PASS CAE independent finding closure');
 await logout();await login('qa_reviewer');await page('readiness');
 await wait(()=>document.querySelector('#form select[name=group]')?.options.length===63,'release group selector');
 await fill('#form [name=release_ref]','SYNTHETIC-BROWSER-UAT');await fill('#form [name=group]','M60');await click('#form form button');
 await wait(()=>document.querySelector('#result').textContent.includes('UAT-600')&&!!document.querySelector('#form select[name=item_code]'),'last UAT group');
 await run(()=>[...document.querySelectorAll('#form > button')].find(b=>b.textContent==='View 60-module UAT progress').click());
 await wait(()=>document.querySelector('#result').textContent.includes('60 record dimuat'),'all module progress rendered');
 await shot('03-uat-progress');console.log('BR-11 PASS release workspace and all 60 module progress');
 await click('#form form button');await wait(()=>document.querySelector('#result').textContent.includes('UAT-600')&&!!document.querySelector('#form select[name=item_code]'),'group restored');
 await fill('#form [name=item_code]','UAT-600');await fill('#form [name=result]','FAIL');await fill('#form [name=rating]','1');await fill('#form [name=evidence_ref]','SYNTHETIC-BROWSER-EVIDENCE');await fill('#form [name=notes]','Fictional failed scenario for workflow rehearsal only');
 await run(()=>document.querySelector('#form select[name=item_code]').closest('form').querySelector('button').click());
 await wait(()=>document.querySelector('#result').textContent.includes('SYNTHETIC-BROWSER-EVIDENCE')&&document.querySelector('#message').textContent==='Transaksi tersimpan','draft evidence persisted');
 const draft=(await admin.query("SELECT id,status FROM irbiam.readiness_evidence WHERE release_ref='SYNTHETIC-BROWSER-UAT' AND item_code='UAT-600'")).rows[0];assert.equal(draft.status,'DRAFT');
 await logout();await login('cae');await page('readiness');await wait(()=>document.querySelector('#form select[name=group]')?.options.length===63,'CAE release selector');
 await fill('#form [name=release_ref]','SYNTHETIC-BROWSER-UAT');await fill('#form [name=group]','M60');await click('#form form button');
 await wait(id=>[...(document.querySelector('#form select[name=id]')?.options||[])].some(o=>o.value===id),'independent evidence review',draft.id);
 await fill('#form [name=id]',draft.id);await run(()=>document.querySelector('#form select[name=id]').closest('form').querySelector('button').click());
 await wait(()=>document.querySelector('#result').textContent.includes('ACCEPTED')&&document.querySelector('#message').textContent==='Transaksi tersimpan','accepted failed evidence');
 const accepted=(await admin.query('SELECT status,result,maker_id,checker_id FROM irbiam.readiness_evidence WHERE id=$1',[draft.id])).rows[0];assert.equal(accepted.status,'ACCEPTED');assert.equal(accepted.result,'FAIL');assert.notEqual(accepted.maker_id,accepted.checker_id);
 await run(()=>[...document.querySelectorAll('#form > button')].find(b=>b.textContent==='View release gate summary').click());
 await wait(()=>document.querySelector('#result').textContent.includes('HOLD'),'failed noncritical evidence blocks release');
 console.log('BR-12 PASS QA evidence, independent review and HOLD decision');
 await logout();assert.equal(await run(async()=> (await fetch('/api/me')).status),401);assert.deepEqual(exceptions,[]);console.log('BR-08 PASS logout, no uncaught browser exceptions');
}finally{
 for(const p of pending.values()){clearTimeout(p.t);p.reject(Error('browser closed'));}pending.clear();if(ws)ws.close();if(chrome){chrome.kill('SIGTERM');await Promise.race([new Promise(r=>chrome.once('exit',r)),sleep(2000)]);if(chrome.exitCode===null)chrome.kill('SIGKILL');}
 if(server)await new Promise(r=>server.close(r));await Promise.all([pool.end(),authPool.end(),admin.end()]);await rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:200});
}
