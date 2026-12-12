// Production CLI behind an isolated TLS reverse proxy; local disposable restore only.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import http from 'node:http';
import https from 'node:https';
import pg from 'pg';
import {encryptSecret,codeForStep} from '../src/mfa.mjs';
const e=process.env,origin='https://127.0.0.1:18768',port=18767;
if(e.HTTPS_TEST_CONFIRM!=='DISPOSABLE_SYNTHETIC_RESTORE'||!e.DEMO_PASSWORD)throw Error('explicit disposable confirmation required');
for(const name of ['TEST_APP_DATABASE_URL','TEST_AUTH_DATABASE_URL','TEST_ADMIN_DATABASE_URL']){const u=new URL(e[name]);if(!['localhost','127.0.0.1'].includes(u.hostname)||u.pathname!=='/irbiam_restore')throw Error('local restored database required');}
const admin=new pg.Pool({connectionString:e.TEST_ADMIN_DATABASE_URL}),dir=await mkdtemp(join(tmpdir(),'irbiam-tls-'));let child,proxy,ca;const key=randomBytes(32),secret=randomBytes(20);
function request(path,{method='GET',data,cookie,requestOrigin=origin}={}){
 return new Promise((resolve,reject)=>{
 const bytes=data===undefined?null:Buffer.from(JSON.stringify(data));const req=https.request(origin+path,{method,ca,rejectUnauthorized:true,headers:{...(cookie?{cookie}:{}),...(method!=='GET'?{origin:requestOrigin}:{}),...(bytes?{'content-type':'application/json','content-length':bytes.length}:{})}},res=>{const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>{const raw=Buffer.concat(chunks).toString();resolve({status:res.statusCode,headers:res.headers,body:res.headers['content-type']?.includes('json')?JSON.parse(raw):raw});});});
 req.on('error',reject);req.setTimeout(10000,()=>req.destroy(Error('request timeout')));req.end(bytes);
 });
}
try{
 const certPath=join(dir,'cert.pem'),keyPath=join(dir,'key.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout',keyPath,'-out',certPath],{stdio:'ignore'});
 ca=await readFile(certPath);
 const account=(await admin.query("SELECT a.id FROM irbiam_identity.account a JOIN irbiam.entity e ON e.id=a.entity_id WHERE e.code='DEMO-SYNTHETIC' AND a.username='demo_qa_reviewer' AND a.active")).rows[0];assert.ok(account);
 await admin.query('UPDATE irbiam_identity.account SET mfa_secret_encrypted=$2,mfa_last_step=NULL WHERE id=$1',[account.id,encryptSecret(secret,key,account.id)]);
 child=spawn(process.execPath,['src/server.mjs'],{env:{...e,NODE_ENV:'production',APP_ORIGIN:origin,BIND_HOST:'127.0.0.1',PORT:String(port),DATABASE_URL:e.TEST_APP_DATABASE_URL,AUTH_DATABASE_URL:e.TEST_AUTH_DATABASE_URL,MFA_KEY_HEX:key.toString('hex')},stdio:['ignore','pipe','pipe']});
 let logs='';for(const s of [child.stdout,child.stderr])s.on('data',x=>{logs=(logs+x.toString()).slice(-2000);});
 proxy=https.createServer({key:await readFile(keyPath),cert:ca},(req,res)=>{
 const headers={...req.headers};delete headers['x-forwarded-for'];delete headers['x-forwarded-host'];delete headers['x-forwarded-proto'];headers['x-forwarded-proto']='https';
 const upstream=http.request({host:'127.0.0.1',port,path:req.url,method:req.method,headers},r=>{res.writeHead(r.statusCode,{...r.headers,'strict-transport-security':'max-age=31536000'});r.pipe(res);});upstream.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});req.pipe(upstream);
 });
 await new Promise((resolve,reject)=>{proxy.once('error',reject);proxy.listen(18768,'127.0.0.1',resolve);});
 const end=Date.now()+15000;let ready=false;while(Date.now()<end){if(child.exitCode!==null)throw Error('production CLI exited: '+logs);try{ready=(await request('/ready')).status===200;}catch{}if(ready)break;await sleep(200);}assert.ok(ready,'production CLI readiness');
 assert.equal((await request('/health')).status,200);console.log('HTTPS-01 PASS production-mode startup and checksum readiness');
 const html=await request('/');assert.equal(html.status,200);assert.match(html.headers['strict-transport-security'],/max-age=31536000/);assert.match(html.headers['content-security-policy'],/frame-ancestors 'none'/);assert.equal(html.headers['cache-control'],'no-store');console.log('HTTPS-02 PASS verified TLS and security headers');
 assert.equal((await request('/api/me')).status,401);
 const login=(otp,requestOrigin=origin)=>request('/api/login',{method:'POST',data:{username:'demo_qa_reviewer',password:e.DEMO_PASSWORD,otp},requestOrigin});
 assert.equal((await login(undefined)).status,401);assert.equal((await login('invalid')).status,401);console.log('HTTPS-03 PASS mandatory MFA');
 const otp=codeForStep(secret,Math.floor(Date.now()/30000));assert.equal((await login(otp,'https://untrusted.invalid')).status,403);
 const success=await login(otp);assert.equal(success.status,200);const setCookie=success.headers['set-cookie'][0];for(const attr of ['Secure','HttpOnly','SameSite=Strict','Max-Age=1800'])assert.ok(setCookie.includes(attr));const cookie=setCookie.split(';')[0];assert.equal((await login(otp)).status,401);console.log('HTTPS-04 PASS origin rejection, secure session and replay denial');
 const me=await request('/api/me',{cookie});assert.equal(me.body.role,'QA_REVIEWER');const group=await request('/api/release-evidence/HTTPS-REHEARSAL/M60',{cookie});assert.equal(group.status,200);assert.equal(group.body.items.at(-1).item_code,'UAT-600');assert.ok(group.body.items.every(x=>x.evidence_status==='NOT_RUN'));console.log('HTTPS-05 PASS authenticated release workspace');
 assert.equal((await request('/api/logout',{method:'POST',data:{},cookie})).status,200);assert.equal((await request('/api/me',{cookie})).status,401);console.log('HTTPS-06 PASS logout and invalidated session');
 const exit=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));child.kill('SIGTERM');const stopped=await Promise.race([exit,sleep(17000).then(()=>null)]);assert.deepEqual(stopped,{code:0,signal:null});console.log('HTTPS-07 PASS graceful production CLI shutdown');
}finally{
 if(child&&child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await Promise.race([new Promise(r=>child.once('exit',r)),sleep(2000)]);}
 if(proxy)await new Promise(r=>proxy.close(r));await admin.end();await rm(dir,{recursive:true,force:true,maxRetries:5});
}
