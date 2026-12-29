import test from 'node:test';
import assert from 'node:assert/strict';

test('preview confirmation binds actor and reviewed payload and expires', async () => {
  const { signPreview, verifyPreview } = await import('../lib/knowledge/preview.mjs');
  const token = signPreview('reviewed payload', 'admin-a', 'fixture-secret', 1000);
  assert.equal(verifyPreview(token, 'reviewed payload', 'admin-a', 'fixture-secret', 2000), true);
  assert.equal(verifyPreview(token, 'changed payload', 'admin-a', 'fixture-secret', 2000), false);
  assert.equal(verifyPreview(token, 'reviewed payload', 'admin-b', 'fixture-secret', 2000), false);
  assert.equal(verifyPreview(token, 'reviewed payload', 'admin-a', 'fixture-secret', 1000000), false);
  assert.equal(verifyPreview(token + 'x', 'reviewed payload', 'admin-a', 'fixture-secret', 2000), false);
});
