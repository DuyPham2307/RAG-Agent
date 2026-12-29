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
const upload = await import('../app/api/admin/knowledge/import/route.ts');
const library = await import('../app/api/admin/knowledge/route.ts');
hooks.deregister();
const origin = 'https://site.test';
Object.assign(process.env, { SITE_URL: origin, SUPABASE_SECRET_KEY: 'sb_secret_fixture', AZURE_OPENAI_ENDPOINT: 'https://test.openai.azure.com', AZURE_OPENAI_KEY: 'fixture', AZURE_OPENAI_EMBEDDING_DEPLOYMENT: 'small' });
const request = body => new Request(origin, { method:'POST', headers:{origin}, body });

test('denied before parsing or service access', async () => {
  for (const handler of [upload.POST, library.POST, library.GET]) {
    assert.equal((await handler(request(null))).status, 403);
  }
});

test('only matching confirmation embeds and stages once', async t => {
  globalThis.actor = {id:'admin'};
  const calls = [];
  globalThis.db = () => ({rpc(name, args) { calls.push([name,args.payload,args]); return {data:'version'}; }});
  const azure = t.mock.method(globalThis,'fetch', async () => Response.json({data:[{index:0,embedding:Array(1536).fill(1)}]}));
  const body = new FormData();
  const text = 'Readable evidence text';
  const bytes = zipSync({'word/document.xml':strToU8(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:t>${text}</w:t></w:p></w:body></w:document>`)});
  body.set('file',new File([bytes],'test.docx',{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}));
  for (const [key,value] of Object.entries({action:'preview',url:'http://unsafe.test',title:'Title',author:'Author',topic:'topic'})) body.set(key,value);
  const send = () => upload.POST(request(body));
  assert.equal((await send()).status,400);
  body.delete('url');
  body.delete('author');
  const preview = await (await send()).json();
  assert.equal(preview.text,text);
  body.set('action','submit');
  assert.equal((await send()).ok,false);
  body.set('previewToken',preview.previewToken);
  body.set('title','Changed');
  assert.equal((await send()).ok,false);
  assert.equal(azure.mock.callCount(),0);
  assert.equal(calls.length,0);
  body.set('title','Title');
  assert.deepEqual(await (await send()).json(),{versionId:'version',status:'pending'});
  assert.equal(azure.mock.callCount(),1);
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],'stage_admin_original');
  assert.deepEqual(Buffer.from(calls[0][2].original_base64,'base64'),Buffer.from(bytes));
  assert.equal(calls[0][1].actor,'admin');
  assert.equal(calls[0][1].chunks[0].body,text);
  assert.equal(calls[0][1].status,undefined);
});

test('editing approved text embeds every replacement chunk before staging', async t => {
  globalThis.actor = {id:'admin'};
  const source = {status:'approved', url:{url:origin}, title:'Title', author:'Author', document_id:documentId, trashed_at:null, topic:'topic'};
  const calls = [];
  globalThis.db = () => ({
    from() { return this; }, select() { return this; }, eq() { return this; },
    maybeSingle: () => ({data:source}),
    rpc(name,{payload}) { calls.push({name,payload}); return {data:'new-version'}; },
  });
  const text = 'Replacement sentence. '.repeat(200).trim();
  const send = () => post({action:'edit',versionId,text});
  const azure = t.mock.method(globalThis,'fetch', async () => Response.error());
  source.trashed_at = '2026-01-01T00:00:00Z';
  assert.equal((await send()).status,409);
  assert.equal(azure.mock.callCount(),0);
  source.trashed_at = null;
  assert.equal((await send()).status,502);
  assert.equal(calls.length,0);
  azure.mock.mockImplementation(async (_, options) => Response.json({
    data:JSON.parse(options.body).input.map((_,index) => ({index,embedding:Array(1536).fill(index+1)})),
  }));
  assert.deepEqual(await (await send()).json(),{versionId:'new-version',status:'pending'});
  assert.equal(calls.length,1);
  assert.equal(calls[0].name,'stage_admin_evidence');
  const {chunks,digest,status} = calls[0].payload;
  assert.equal(status,undefined);
  assert.match(digest,/^[a-f0-9]{64}$/);
  assert.ok(chunks.length > 1);
  assert.equal(chunks.map(c => c.body).join(''),text);
  chunks.forEach((c,i) => assert.equal(c.embedding[0],i+1));
});
const versionId = '00000000-0000-4000-8000-000000000001';
const documentId = '00000000-0000-4000-8000-000000000002';
const approval = {action:'approve', versionId, documentId, reviewed:true, adultScope:true,
  qualityOk:true, noConflict:true};
const post = (body, source = origin) => library.POST(new Request(origin, {
  method:'POST', headers:{origin:source, 'content-type':'application/json'}, body:JSON.stringify(body),
}));

test('approval blocks unauthorized, cross-origin and malformed submissions before DB access', async () => {
  let accesses = 0;
  globalThis.db = () => { accesses++; throw new Error('unexpected access'); };
  globalThis.actor = null;
  assert.equal((await post(approval)).status,403);
  globalThis.actor = {id:'admin'};
  assert.equal((await post(approval,'https://other.test')).status,403);
  for (const key of ['reviewed','adultScope','qualityOk','noConflict']) {
    for (const value of ['true',1,false,undefined]) {
      assert.equal((await post({...approval,[key]:value})).status,400);
    }
  }
  for (const change of [{versionId:'bad'}, {documentId:undefined}, {documentId:'bad'},
    {url:null}, {url:'http://unsafe.test'}, {url:'https://user@example.org'}]) {
    assert.equal((await post({...approval,...change})).status,400);
  }
  assert.equal(accesses,0);
});

test('approval accepts a void RPC result, uses server actor, and hides rejection details', async () => {
  globalThis.actor = {id:'admin'};
  const calls = [];
  globalThis.db = () => ({rpc(name,args) {
    calls.push([name,args]);
    return args.payload.documentId === documentId && calls.length === 1
      ? {data:null,error:null} : {data:null,error:{message:'private database detail'}};
  }});
  const res = await post({...approval,actor:'forged',status:'approved'});
  assert.equal(res.status,200, await res.clone().text());
  assert.deepEqual(await res.json(),{status:'approved'});
  const {action,...expected} = approval;
  assert.deepEqual(calls[0],['approve_admin_evidence',{payload:{...expected,actor:'admin'}}]);
  for (const body of [approval,{...approval,documentId:versionId}]) {
    const rejected = await post(body);
    assert.equal(rejected.status,409);
    assert.deepEqual(await rejected.json(),{error:'Could not approve version.'});
  }
});
test('trash and restore target only a version and use the authenticated actor', async () => {
  globalThis.actor = {id:'admin'};
  const calls = [];
  globalThis.db = () => ({rpc(name, args) { calls.push([name,args]); return {error:null}; }});
  for (const action of ['delete-document','restore-document','delete','restore']) {
    assert.equal((await post({action,documentId})).status,400);
  }
  for (const action of ['delete-document','restore-document']) {
    assert.equal((await post({action,documentId,versionId})).status,400);
  }
  assert.equal(calls.length,0);
  for (const [action,status] of [['delete','trashed'],['restore','restored']]) {
    const response = await post({action,versionId,documentId,actor:'fake'});
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{status});
    assert.deepEqual(calls.pop(),['manage_admin_evidence',{payload:{action,actor:'admin',versionId}}]);
  }
});


const downloadRequest = (query = `download=${versionId}`) => new Request(`${origin}/api/admin/knowledge?${query}`);

test('library and detail return version numbers and trash timestamps', async () => {
  globalThis.actor = {id:'admin'};
  const row = {id:versionId,document_id:documentId,version_no:3,trashed_at:'2026-01-01T00:00:00Z'};
  const queries = [];
  globalThis.db = () => ({from(table) { return {select(fields) {
    queries.push([table,fields.split(',')]);
    if (table === 'documents') return {data:[{id:documentId}]};
    return {order:()=>({data:[row]}),eq:()=>({maybeSingle:()=>({data:table === 'knowledge_originals' ? {version_id:versionId} : {...row,documents:{url:origin}}})})};
  }}; }});
  const list = await (await library.GET(new Request(origin))).json();
  assert.deepEqual(list.versions,[row]);
  const {version} = await (await library.GET(downloadRequest(`version=${versionId}`))).json();
  for (const key of ['version_no','trashed_at']) {
    assert.equal(version[key],row[key]);
    assert.deepEqual(queries.filter(([,fields])=>fields.includes(key)).map(([table])=>table),['document_versions','document_versions']);
  }
});

test('original download denies non-admin before accessing storage', async () => {
  globalThis.actor = null;
  let calls = 0;
  globalThis.db = () => { calls++; throw new Error('Unexpected DB access'); };
  assert.equal((await library.GET(downloadRequest())).status, 403);
  assert.equal(calls, 0);
});

test('admin downloads exact original bytes as a private attachment', async () => {
  globalThis.actor = {id:'admin'};
  globalThis.db = () => ({from: () => ({select: () => ({eq: () => ({maybeSingle: () => ({data:{filename:"Tệp gốc (1).docx",bytes:'\\x00f401ff'}})})})})});
  const response = await library.GET(downloadRequest());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-disposition'), "attachment; filename*=UTF-8''T%E1%BB%87p%20g%E1%BB%91c%20%281%29.docx");
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new Uint8Array([0,244,1,255]));
});

test('download rejects ambiguous IDs and corrupt stored bytes', async () => {
  globalThis.actor = {id:'admin'};
  let data = {filename:'test.pdf',bytes:'\\x00ffz'};
  globalThis.db = () => ({from: () => ({select: () => ({eq: () => ({maybeSingle: () => ({data})})})})});
  assert.equal((await library.GET(downloadRequest(`download=${versionId}&download=${versionId}`))).status,400);
  assert.equal((await library.GET(downloadRequest())).status,502);
  data = null;
  assert.equal((await library.GET(downloadRequest())).status,404);
});

