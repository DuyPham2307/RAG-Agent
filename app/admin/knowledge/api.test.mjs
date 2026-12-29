import assert from 'node:assert/strict';
import test from 'node:test';
import { knowledgeRequest, versionStatus, changeVersionTrash, restorable, groupVersions } from './api.ts';

test('versions group by document and library picks newest nontrashed version number', () => {
  const row = (id, document_id, version_no, trashed_at = null) => ({id, document_id, version_no, trashed_at});
  const rows = [row('v1', 'a', 1), row('v3', 'a', 3, '2026-01-01'), row('v2', 'a', 2), row('v4', 'b', 1), row('v5', 'c', 1, '2026-01-01')];
  const groups = groupVersions(rows);
  assert.deepEqual(groups.get('a').map(v => v.id), ['v3', 'v2', 'v1']);
  const library = groupVersions(rows, 'browse');
  assert.deepEqual(library.get('a').map(v => v.id), ['v2']);
  assert.equal(library.has('c'), false);
  assert.deepEqual(groups.get('b').map(v => v.id), ['v4']);
});

test('restore is disabled at the seven-day boundary', () => {
  const trashed = '2026-01-01T00:00:00Z';
  const deadline = Date.parse('2026-01-08T00:00:00Z');
  assert.equal(restorable(trashed, deadline - 1), true);
  assert.equal(restorable(trashed, deadline), false);
});

test('trash actions send only action and version ID', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.method, JSON.parse(options.body)]);
    return new Response(null, {status:204});
  });
  await changeVersionTrash('delete', 'v2');
  await changeVersionTrash('restore', 'v2');
  assert.deepEqual(calls, [
    ['/api/admin/knowledge', 'POST', {action:'delete', versionId:'v2'}],
    ['/api/admin/knowledge', 'POST', {action:'restore', versionId:'v2'}],
  ]);
});

test('knowledge requests bypass cache and hide server error details', async t => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/admin/knowledge?version=123');
    assert.equal(options.cache, 'no-store');
    return new Response('private details', { status: 403 });
  });
  await assert.rejects(knowledgeRequest('?version=123'), /không có quyền truy cập/);
  assert.equal(versionStatus('pending'), 'Chờ duyệt');
  assert.equal(versionStatus('withdrawn'), 'Đã lưu trữ');
});
