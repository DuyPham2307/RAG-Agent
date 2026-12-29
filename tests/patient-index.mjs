import test from 'node:test';
import assert from 'node:assert/strict';
import { patientChunks } from '../lib/patients/indexing.ts';

test('indexes both sources in input order', async () => {
  const chunks = await patientChunks('Synthetic', 'Report', async () => [0,1].map(index => ({index, embedding:Array(1536).fill(index+1)})).reverse());
  assert.deepEqual(chunks.map(c => [c.source,c.body,c.embedding[0]]), [['note','Synthetic',1],['attachment','Report',2]]);
  await assert.rejects(patientChunks('Synthetic', null, async () => []));
});
