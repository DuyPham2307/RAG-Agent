import assert from 'node:assert/strict';
import test from 'node:test';
import { answerParts } from '../app/expert/knowledge/answer-parts.ts';

test('inline references resolve to distinct evidence within each answer', () => {
  assert.deepEqual(answerParts('First [K1]\nSecond [K1] and [P9]', [{ref:'K1'}, {ref:'K1'}]), [
    'First ', 0, '\nSecond ', 1, ' and [P9]',
  ]);
  assert.deepEqual(answerParts('No evidence [K1]', []), ['No evidence [K1]']);
});
