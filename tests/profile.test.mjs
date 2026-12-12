import test from 'node:test';import assert from 'node:assert/strict';import {heatmap} from '../src/profile.mjs';
test('heatmap separates unknown and counts approved exposure',()=>{const r=heatmap([{iri:'70',residual_category:'2'},{iri:null,residual_category:null},{iri:'29',residual_category:'1'}]);assert.equal(r.unassessed,1);assert.equal(r.assessed,2);assert.equal(r.matrix[3][1],1);assert.equal(r.matrix[0][0],1);});
test('invalid results not interpreted as low risk',()=>{assert.equal(heatmap([{iri:'bad',residual_category:'1'}]).unassessed,1);});
