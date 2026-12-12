import test from 'node:test';import assert from 'node:assert/strict';import {timeVariance} from '../src/timesheet.mjs';
test('variance and utilization use approved minutes',()=>assert.deepEqual(timeVariance(600,300),{plannedMinutes:600,approvedMinutes:300,varianceMinutes:-300,utilizationPct:50}));
test('zero plan undefined utilization and invalid inputs rejected',()=>{assert.equal(timeVariance(0,10).utilizationPct,null);assert.throws(()=>timeVariance(-1,0));assert.throws(()=>timeVariance(1,1.5));});
