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

test('rechecks patient evidence, validates exact citations, separates cases and source', async t => {
  Object.assign(process.env,{SITE_URL:'https://site.test',LLM_BASE_URL:'https://router.test/v1/',LLM_MODEL:'demo',LLM_API_KEY:'fake',AZURE_OPENAI_ENDPOINT:'https://demo.openai.azure.com',AZURE_OPENAI_KEY:'fake',AZURE_OPENAI_EMBEDDING_DEPLOYMENT:'embed'});
  globalThis.expert={id:'actor'};
  const id='11111111-1111-1111-1111-111111111111';
  const row={id,patient_id:id,patient_name:'Case A',source:'attachment',note_date:'2026-01-01',ordinal:37,version_id:id,body:'Ngủ ít.'};
  let quote=row.body, changed=false, revoke=false, calls=[];
  globalThis.database=()=>({rpc:async(name,args)=>{
    calls.push([name,args]);
    if(name==='search_hybrid_knowledge') return {data:[{id,version_id:id,title:'Book',body:'Text.',section:'Giấc ngủ',start_offset:123,end_offset:128,ordinal:9}]};
    return {data:changed?[]:[row]};
  }});
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(String(url).endsWith('/embeddings')) return new Response(null,{status:429});
    assert.equal(String(url),'https://router.test/v1/chat/completions');
    assert.equal(JSON.parse(options.body).messages.length,2);
    changed=quote==='stale';
    if(revoke) globalThis.expert=null;
    return Response.json({choices:[{message:{content:JSON.stringify({citations:[{ref:quote==='library'?'K1':'P1',quote:changed?row.body:quote,content:'Thời lượng ngủ thấp.'}]})}}]});
  });
  const result=await (await request('Ngủ',id)).json();
  assert.equal(result.status,'answered');
  assert.match(result.answer,/Thời lượng ngủ thấp\./);
  assert.match(result.answer,/\[P1\]/);
  assert.equal(result.citations[0].quote,row.body);
  assert.match(JSON.stringify(result.citations[0]),/\b37\b/);
  const {ref,source,patient_name,note_date}=result.citations[0];
  assert.deepEqual({ref,source,patient_name,note_date},{ref:'P1',source:'attachment',patient_name:'Case A',note_date:'2026-01-01'});
  assert.deepEqual(calls.slice(0,2).map(c=>c[0]),['search_patient_evidence','search_patient_evidence']);
  assert.deepEqual(calls[0][1],{p_actor:'actor',p_case:id,query_text:'Ngủ',query_vector:null});
  quote='invented';
  const missing=await (await request('Ngủ',null,true)).json();
  assert.equal(missing.status,'insufficient_evidence');
  assert.deepEqual(missing.citations,[]);
  assert.match(missing.answer,/(?:hồ sơ|bệnh nhân)/i);
  assert.doesNotMatch(missing.answer,/\[(?:P|K)\d+\]|Thời lượng ngủ thấp/);
  assert.equal(calls[2][1].p_case,null);
  assert.equal(calls[3][0],'search_hybrid_knowledge');
  quote='stale';
  assert.equal((await request('Ngủ',id)).status,409);
  changed=false;revoke=true;quote=row.body;
  assert.equal((await request('Ngủ',id)).status,403);
});

test('expert gate, bounds, exact library citations and keyword fallback', async t => {
  Object.assign(process.env,{SITE_URL:'https://site.test',LLM_BASE_URL:'https://router.test/v1/',LLM_MODEL:'demo',LLM_API_KEY:'fake',AZURE_OPENAI_ENDPOINT:'https://example.openai.azure.com',AZURE_OPENAI_KEY:'test',AZURE_OPENAI_EMBEDDING_DEPLOYMENT:'embed'});
  let calls=0,embeddings=0,quote='Text.';
  globalThis.expert=null;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(String(url).endsWith('/embeddings')) {embeddings++;return new Response(null,{status:503});}
    return Response.json({choices:[{message:{content:JSON.stringify({citations:[{ref:'K1',quote,content:'Thông tin tham khảo.'}]})}}]});
  });
  globalThis.database=()=>({rpc:async(name,args)=>{calls++;assert.equal(name,'search_hybrid_knowledge');assert.equal(args.query_vector,null);return {data:[{id:'doc',version_id:'v',title:'Book',body:'Text.',section:'Giấc ngủ',start_offset:123,end_offset:128,ordinal:9}]};}});
  const search=query=>POST(new Request('https://site.test/api/expert/knowledge',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({query})}));
  assert.equal((await search('x')).status,403);
  globalThis.expert={id:'actor'};
  for(const invalid of ['',123,'x'.repeat(241),'x\0y']) assert.equal((await search(invalid)).status,400);
  assert.equal(calls,0);
  const res=await search('topic');
  const {answer,citations,searchMode,status}=await res.json();
  assert.equal(searchMode,'keyword');
  assert.equal(status,'answered');
  assert.ok(answer.includes('Thông tin tham khảo.'));
  assert.ok(answer.includes('[K1]'));
  assert.equal(citations.length,1);
  const location=JSON.stringify(citations[0]);
  assert.match(location,/Giấc ngủ/);
  assert.match(location,/\b123\b/);
  assert.match(location,/\b128\b/);
  const {id,version_id,source,title,ref,quote:excerpt}=citations[0];
  assert.deepEqual({id,version_id,source,title,ref,excerpt},{id:'doc',version_id:'v',source:'library',title:'Book',ref:'K1',excerpt:'Text.'});
  assert.match(res.headers.get('cache-control'),/no-store/);
  assert.equal(embeddings,1);assert.equal(calls,2);
  quote='invented';
  const missing=await (await search('topic')).json();
  assert.equal(missing.status,'insufficient_evidence');
  assert.deepEqual(missing.citations,[]);
  assert.match(missing.answer,/(?:thư viện|tài liệu)/i);
  assert.doesNotMatch(missing.answer,/\[K\d+\]|Thông tin tham khảo/);
});

test('temporary embedding failure uses keyword; invalid embedding credentials fail closed', async t => {
  globalThis.expert={id:'expert'};
  Object.assign(process.env,{SITE_URL:'https://site.test',LLM_BASE_URL:'https://router.test/v1/',LLM_MODEL:'demo',LLM_API_KEY:'fake',AZURE_OPENAI_ENDPOINT:'https://example.openai.azure.com',AZURE_OPENAI_KEY:'test',AZURE_OPENAI_EMBEDDING_DEPLOYMENT:'embed'});
  const fetch=t.mock.method(globalThis,'fetch',async()=>new Response('provider detail',{status:503}));
  let calls=0;
  globalThis.database=()=>({rpc:async(_,args)=>{calls++;assert.equal(args.query_vector,null);return {data:[]};}});
  assert.equal((await (await POST(new Request('https://site.test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({query:'x'})}))).json()).searchMode,'keyword');
  fetch.mock.mockImplementation(async()=>new Response(null,{status:401}));
  const response=await POST(new Request('https://site.test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({query:'x'})}));
  assert.equal(response.status,502);
  assert.deepEqual(await response.json(),{error:'Không thể tạo embedding.'});
  assert.equal(calls,2);
});

test('retention uses explicit lifecycle markers and approved knowledge', () => {
  const sql=readFileSync(new URL('../supabase/migrations/002_knowledge.sql',import.meta.url),'utf8');
  assert.match(sql,/trashed_at > clock_timestamp\(\) - interval '7 days'/);
  assert.match(sql,/cutoff timestamptz := clock_timestamp\(\) - interval '7 days'/);
  assert.match(sql,/trashed_at <= cutoff/);
  const retrieval=readFileSync(new URL('../supabase/migrations/004_retrieval.sql',import.meta.url),'utf8');
  assert.match(retrieval,/v.status = 'approved'/);
  assert.doesNotMatch(sql.slice(sql.indexOf("create function public.restore_admin_document")),/created_at|cron\./);
});