import test from 'node:test';import assert from 'node:assert/strict';import {profileScore,emergingScore} from '../src/forward-risk.mjs';
test('illustrative monthly composite: workbook rounding',()=>{const r=profileScore({credit:2,market:2,liquidity:2,operational:2,legal:2,reputation:2,strategic:2,compliance:3,kpmr:2});assert.equal(r.inherent,2.125);assert.equal(r.composite,2);});
test('emerging score source method and cap',()=>{assert.equal(emergingScore({likelihood:4,impact:5,velocity:5,preparedness:3}).score,96);assert.equal(emergingScore({likelihood:5,impact:5,velocity:5,preparedness:1}).score,100);});
test('missing or invalid rating rejected',()=>{assert.throws(()=>profileScore({}));assert.throws(()=>emergingScore({likelihood:6,impact:5,velocity:5,preparedness:1}));});
