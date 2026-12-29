import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('original document route is admin-only, bounded, private, and downloads binary safely',()=>{
 const sql=readFileSync('supabase/migrations/002_knowledge.sql','utf8');
 const route=readFileSync('app/api/admin/knowledge/route.ts','utf8');
 const api=readFileSync('lib/knowledge/api.ts','utf8');
 assert.match(sql,/octet_length\(bytes\) between 1 and 10485760/);
 assert.match(sql,/revoke all on public\.knowledge_originals from public, anon, authenticated/);
 assert.match(sql,/stage_admin_original/);
 assert.match(route,/return adminRequest\(req/);
 assert.match(route,/Content-Disposition/);assert.match(route,/Cache-Control.*private, no-store/);
 assert.match(api,/original_base64/);
});
