import test from 'node:test';import assert from 'node:assert/strict';import {drawSample} from '../src/sampling.mjs';
const seed='ab'.repeat(32),pop=Array.from({length:23},(_,i)=>'TX'+i);
test('random sample repeatable independent of original ordering',()=>{const a=drawSample(pop,7,'RANDOM',seed),b=drawSample([...pop].reverse(),7,'RANDOM',seed);assert.deepEqual(a,b);assert.equal(new Set(a.selected).size,7);});
test('systematic sample preserves population order and selects exact size',()=>{const a=drawSample(pop,7,'SYSTEMATIC',seed);assert.equal(new Set(a.selected).size,7);assert.deepEqual(a.selected,[...a.selected].sort((a,b)=>pop.indexOf(a)-pop.indexOf(b)));assert.deepEqual(drawSample(pop,23,'SYSTEMATIC',seed).selected,pop);});
test('invalid duplicate or excessive sample rejected',()=>{assert.throws(()=>drawSample(['A','A'],1,'RANDOM',seed));assert.throws(()=>drawSample(pop,24,'RANDOM',seed));assert.throws(()=>drawSample(pop,1,'UNKNOWN',seed));});
