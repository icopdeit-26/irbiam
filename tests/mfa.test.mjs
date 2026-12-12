import test from 'node:test';import assert from 'node:assert/strict';import {base32,parseMfaKey,encryptSecret,decryptSecret,codeForStep,verifyTotp} from '../src/mfa.mjs';
const secret=Buffer.from('12345678901234567890'),key=parseMfaKey('ab'.repeat(32));
test('RFC 6238 SHA1 known vector truncated to 6 digits',()=>assert.equal(codeForStep(secret,1),'287082'));
test('valid current and adjacent code; malformed rejected',()=>{assert.equal(verifyTotp(secret,'287082',59000),1);assert.equal(verifyTotp(secret,'287082',89000),1);assert.equal(verifyTotp(secret,'287082',150000),null);assert.equal(verifyTotp(secret,'123',59000),null);});
test('authenticated encryption binds secret to account',()=>{const enc=encryptSecret(secret,key,'a');assert.deepEqual(decryptSecret(enc,key,'a'),secret);assert.throws(()=>decryptSecret(enc,key,'b'));assert.notEqual(enc,encryptSecret(secret,key,'a'));assert.throws(()=>parseMfaKey('short'));});
test('base32 encoding',()=>assert.equal(base32(Buffer.from('foo')),'MZXW6'));
