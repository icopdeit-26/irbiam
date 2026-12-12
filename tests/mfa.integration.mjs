import test from 'node:test';import assert from 'node:assert/strict';import pg from 'pg';import {createApp} from '../src/server.mjs';import {hashPassword} from '../src/identity.mjs';import {encryptSecret,parseMfaKey,codeForStep} from '../src/mfa.mjs';
process.env.NODE_ENV='test';
test('MFA required, wrong OTP denied, valid OTP creates session, replay denied',async()=>{
 const admin=new pg.Pool({connectionString:process.env.TEST_ADMIN_DATABASE_URL}),pool=new pg.Pool({connectionString:process.env.TEST_APP_DATABASE_URL});
 const e='20000000-0000-4000-8000-000000000001',a='20000000-0000-4000-8000-000000000002',pw='disposable-mfa-test-password',secret=Buffer.from('12345678901234567890'),keyHex='ab'.repeat(32);
 const authPool=new pg.Pool({connectionString:process.env.TEST_AUTH_DATABASE_URL});const server=await createApp({pool,authPool,origin:'http://test.local',secure:false,requireMfa:true,mfaKeyHex:keyHex});
 await assert.rejects(createApp({pool,authPool:pool,origin:'http://test.local',secure:false}),/HTTPS origin|required/);
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/api/login';
 const login=otp=>fetch(url,{method:'POST',headers:{origin:'http://test.local','content-type':'application/json'},body:JSON.stringify({username:'mfa-test',password:pw,otp})});
 try{await admin.query('INSERT INTO irbiam.entity(id,code,name) VALUES($1,$2,$3)',[e,'MFA-TEST','Synthetic MFA']);await admin.query('INSERT INTO irbiam_identity.account(id,entity_id,username,password_hash,role,mfa_secret_encrypted) VALUES($1,$2,$3,$4,$5,$6)',[a,e,'mfa-test',await hashPassword(pw),'VIEWER',encryptSecret(secret,parseMfaKey(keyHex),a)]);
 assert.equal((await login(undefined)).status,401);assert.equal((await login('invalid')).status,401);const otp=codeForStep(secret,Math.floor(Date.now()/30000));const good=await login(otp);assert.equal(good.status,200);assert.ok(good.headers.get('set-cookie'));assert.equal((await login(otp)).status,401);
 const count=(await admin.query('SELECT count(*)::int n FROM irbiam_identity.session WHERE account_id=$1',[a])).rows[0].n;assert.equal(count,1);
 }finally{await new Promise(r=>server.close(r));await pool.end();await authPool.end();await admin.end();}
});
