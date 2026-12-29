import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('global not found explains next actions and gives navigation',()=>{
 const file=readFileSync('app/not-found.tsx','utf8');
 assert.match(file,/Không tìm thấy trang/); assert.match(file,/href="\/"/); assert.match(file,/href="\/expert\/knowledge"/); assert.match(file,/href="\/tro-giup"/);
});
