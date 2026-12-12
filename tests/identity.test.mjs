import test from 'node:test';import assert from 'node:assert/strict';import {hashPassword,verifyPassword,allowed,permissions,newToken,tokenHash,cookieToken} from '../src/identity.mjs';
test('salted password hashing and verification',async()=>{const p='synthetic-test-password';const a=await hashPassword(p),b=await hashPassword(p);assert.notEqual(a,b);assert.equal(await verifyPassword(p,a),true);assert.equal(await verifyPassword('wrong',a),false);});
test('weak password rejected',async()=>assert.rejects(hashPassword('weak')));
test('three lines separation',()=>{assert.equal(allowed('AUDITOR','event:create'),false);assert.equal(allowed('RISK_REPORTER','event:validate'),false);assert.equal(allowed('RISK_VALIDATOR','event:validate'),true);assert.equal(allowed('ACCOUNTING','gl:create'),true);assert.equal(allowed('VIEWER','master:create'),false);assert.equal(allowed('toString','read'),false);});
test('opaque token and hash',()=>{const t=newToken();assert.equal(t.length,43);assert.equal(cookieToken('x=y; irbiam_session='+t),t);assert.equal(tokenHash(t).length,64);assert.equal(cookieToken('irbiam_session=bad'),null);});

test('permission arrays cannot be mutated',()=>{assert.throws(()=>permissions.VIEWER.push('plan:approve'),TypeError);assert.equal(allowed('VIEWER','plan:approve'),false);});
