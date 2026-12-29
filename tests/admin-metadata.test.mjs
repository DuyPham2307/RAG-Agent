import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { zipSync, strToU8 } from 'fflate';

const hooks = registerHooks({ resolve(name, context, next) {
  if (!name.startsWith('@/')) return next(name, context);
  const path = name.slice(2);
  if (['lib/knowledge/admin', 'lib/supabase/server'].includes(path)) {
    return next('data:text/javascript,export const requireKnowledgeAdmin=()=>globalThis.actor,getAdminClient=()=>globalThis.db()');
  }
  return next(new URL('../' + path + (path.endsWith('.mjs') ? '' : '.ts'), import.meta.url).href, context);
} });
const {metadata}=await import('../lib/knowledge/api.ts');hooks.deregister();
const defaults={url:'',title:'Tài liệu',author:'',topic:'Sức khỏe tinh thần'};
test('title and topic required while source metadata stays optional',()=>{
 assert.deepEqual(metadata(k=>defaults[k]),defaults);
 assert.throws(()=>metadata(k=>({...defaults,title:''})[k]),/Invalid title/);
 assert.throws(()=>metadata(k=>({...defaults,topic:' '})[k]),/Invalid topic/);
});