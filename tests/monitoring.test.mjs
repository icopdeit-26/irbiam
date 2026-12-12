import test from 'node:test';import assert from 'node:assert/strict';import {lossTotals} from '../src/monitoring.mjs';
test('exact IDR aggregation beyond safe integer',()=>assert.deepEqual(lossTotals([{gross_idr:'9007199254740993',recovery_idr:'1'},{gross_idr:'5',recovery_idr:'2'}]),{gross_idr:'9007199254740998',recovery_idr:'3',net_idr:'9007199254740995'}));
test('empty totals and invalid recoveries',()=>{assert.equal(lossTotals([]).net_idr,'0');assert.throws(()=>lossTotals([{gross_idr:'1',recovery_idr:'2'}]));});
