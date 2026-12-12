import test from 'node:test';import assert from 'node:assert/strict';import {competencyMatch} from '../src/resources.mjs';
test('unassessed AU does not imply competency',()=>assert.equal(competencyMatch([],[]).status,'UNASSESSED'));
test('missing and low skills are gaps',()=>{const r=competencyMatch([{skill_code:'A',min_proficiency:4},{skill_code:'B',min_proficiency:3}],[{skill_code:'A',proficiency:2}]);assert.equal(r.status,'GAP');assert.equal(r.gaps[0].gap,2);assert.equal(r.gaps[1].available,null);});
test('all required skills fulfilled',()=>assert.equal(competencyMatch([{skill_code:'A',min_proficiency:3}],[{skill_code:'A',proficiency:4}]).status,'MATCH'));
