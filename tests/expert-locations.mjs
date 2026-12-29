import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

const hooks = registerHooks({ resolve(name, context, next) {
  if (name === '@/lib/expert/access' || name === '@/lib/supabase/server')
    return next('data:text/javascript,export const requireKnowledgeAdmin=()=>null,requireExpert=()=>globalThis.expert,getAdminClient=()=>globalThis.database(),getClient=()=>null');
  if (name.startsWith('@/')) return next(new URL('../' + name.slice(2) + (name.endsWith('.mjs') ? '' : '.ts'), import.meta.url).href, context);
  return next(name, context);
}});
const { POST } = await import('../app/api/expert/knowledge/route.ts');
const { POST: patients } = await import('../app/api/expert/patients/route.ts');
hooks.deregister();

const request=(query,id=null,includeLibrary=false)=>patients(new Request('https://site.test/api/expert/patients',{
  method:'POST',headers:{origin:'https://site.test','content-type':'application/json'},body:JSON.stringify({query,id,includeLibrary})
}));

import { missing } from '../lib/chat/pipeline.ts';

test('answers cite verified visit and library locations only', async t => {
  Object.assign(process.env,{SITE_URL:'https://site.test',LLM_BASE_URL:'https://router.test/v1/',LLM_MODEL:'demo',LLM_API_KEY:'fake',AZURE_OPENAI_ENDPOINT:'https://demo.openai.azure.com',AZURE_OPENAI_KEY:'fake',AZURE_OPENAI_EMBEDDING_DEPLOYMENT:'embed'});
  globalThis.expert={id:'actor'};
  const id='11111111-1111-1111-1111-111111111111';
  const row={id,patient_id:id,patient_name:'Case A',source:'attachment',note_date:'2026-01-01',version_id:id,body:'Ngủ ít.'};
  const book={id,version_id:id,title:'Book',body:'Text.',section:'Page 3',start_offset:0,end_offset:5,ordinal:0};
  globalThis.database=()=>({rpc:async name=>({data:[name==='search_patient_evidence'?row:book]})});
  const entry={ref:'K1',quote:'Text.',content:'Book fact',section:'Fake'};
  t.mock.method(globalThis,'fetch',async url=>String(url).endsWith('/embeddings') ? new Response(null,{status:429}) :
    Response.json({choices:[{message:{content:JSON.stringify({citations:[{ref:'P1',quote:row.body,content:'Visit fact'},entry]})}}]}));
  const ask=async()=> (await request('topic',id,true)).json();
  const result=await ask();
  assert.match(result.answer,/Visit fact \[P1\]\s+Book fact \[K1\]/);
  const [visit,doc]=result.citations;
  assert.equal(visit.note_date,row.note_date);
  assert.equal(visit.source,row.source);
  assert.equal(visit.quote,row.body);
  assert.equal(doc.section,book.section);
  assert.equal(doc.start_offset,0);
  assert.equal(doc.end_offset,5);
  for(const content of [undefined,' ','x'.repeat(601),'x [P1]','https://bad.test','www.bad.test']) {
    entry.content=content;
    const invalid=await ask();
    assert.deepEqual(invalid.citations,[]);
    assert.equal(invalid.answer,missing(true,true));
  }
  entry.content='Fact'; entry.quote='invented';
  assert.deepEqual((await ask()).citations,[]);
});
