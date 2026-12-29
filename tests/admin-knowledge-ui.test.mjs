import '../app/admin/knowledge/api.test.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('review and import retain source checks without retired metadata', () => {
  const library = readFileSync('app/admin/knowledge/library.tsx', 'utf8');
  const form = readFileSync('app/admin/knowledge/import/form.tsx', 'utf8');
  assert.doesNotMatch(library + form, /published|rights|expires_?at|(?:delete|restore)-document/i);
  assert.match(library, /!reviewed \|\| !adultScope \|\| !qualityOk \|\| !noConflict/);
  assert.match(library, /!current.url && !current.hasOriginal/);
  assert.match(library, /<summary>\{document.title\}<\/summary>/);
  assert.match(library, /action === "delete" && !confirmed/);
  assert.match(form, /name="topic"[^>]*required/);
});
