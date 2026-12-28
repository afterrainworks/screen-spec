import {decide} from '../app/decision.mjs';
import {cases,failures} from './oracle.mjs';
import assert from 'node:assert/strict';
assert.equal(cases.length,330);
assert.deepEqual(failures(decide),[]);
assert.equal(new Set(cases.map(c=>c.id)).size,330);
console.log('PASS: 330 independent examples');
