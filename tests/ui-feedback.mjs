import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
for(const page of ['admin/knowledge/library','admin/knowledge/import/form']) test(page+' uses in-app feedback',()=>{
 const source=readFileSync(`app/${page}.tsx`,'utf8');
 assert.ok(!/window\.(prompt|confirm|alert)\(/.test(source));
 assert.ok(source.includes('useFeedback('));
});
