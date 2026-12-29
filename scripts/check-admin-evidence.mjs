// node scripts/check-admin-evidence.mjs <directory containing node_modules/@electric-sql/{pglite,pglite-pgvector}>
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
const load = createRequire(resolve(process.argv[2] ?? '.', 'local.cjs'));
const { PGlite } = load('@electric-sql/pglite');
const { vector } = load('@electric-sql/pglite-pgvector');
const db = new PGlite({ extensions: { vector } });
const sql = async (q, ...args) => (await db.query(q, args)).rows;
const migrate = async name => db.exec(await readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8'));
const body = 'example evidence';
const chunk = { body, embedding: Array(1536).fill(1), ordinal: 0, start: 0, end: body.length, section: 'intro' };
const doc = { url: 'https://example.org/test', title: 'Example', author: 'Tester', topic: 'test', actor: 'admin', text: body, digest: 'new', chunks: [chunk] };
const stage = async changes => (await sql('select stage_admin_evidence($1) as id', { ...doc, ...changes }))[0].id;
const manage = (versionId, action) => sql('select manage_admin_evidence($1)', { versionId, action, actor: 'reviewer' });
const approve = (versionId, documentId, overrides = {}) => sql('select approve_admin_evidence($1)', {
  versionId, documentId, actor: 'reviewer', reviewed: true, adultScope: true,
  qualityOk: true, noConflict: true, ...overrides,
});
try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; grant usage on schema auth to authenticated;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true),'')::uuid $$`);
  await migrate('001_access');
  if (process.argv.includes('--after-001')) {
    await db.exec(`create function public.stage_admin_original(payload jsonb, filename text, original_base64 text) returns uuid language sql as $$select null::uuid$$;
      create function public.stage_admin_evidence(payload jsonb) returns uuid language sql as $$select null::uuid$$;
      create function public.approve_admin_evidence(payload jsonb) returns void language sql as $$select null::void$$;
      create function public.manage_admin_evidence(payload jsonb) returns void language sql as $$select null::void$$;
      create function public.delete_admin_document(payload jsonb) returns void language sql as $$select null::void$$;`);
  }
  for (const name of ['002_knowledge','003_patients','004_retrieval']) await migrate(name);
  const firstExpert = '00000000-0000-4000-8000-000000000001';
  const secondExpert = '00000000-0000-4000-8000-000000000002';
  await sql('insert into auth.users values ($1), ($2)', firstExpert, secondExpert);
  await sql("select set_config('test.uid',$1,false)", firstExpert);
  await db.exec('set role authenticated');
  assert.deepEqual(await sql('update profiles set adult=true returning id'), [{id:firstExpert}]);
  assert.deepEqual(await sql('select id,adult from profiles'), [{id:firstExpert, adult:true}]);
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`set role ${role}`);
    for (const name of ['delete_admin_document','restore_admin_document']) {
      assert.deepEqual(await sql(`select to_regprocedure('public.${name}(jsonb)') as rpc`), [{rpc:null}]);
    }
    await assert.rejects(sql('select bytes from knowledge_originals'), /permission denied/);
    await assert.rejects(sql('select stage_admin_original($1,$2,$3)', {}, 'test.pdf','AA=='), /permission denied/);
    await assert.rejects(stage({}), /permission denied/);
    await assert.rejects(approve(firstExpert, firstExpert), /permission denied/);
    await assert.rejects(manage(firstExpert, 'delete'), /permission denied/);
    for (const query of ["select * from search_expert_knowledge('example')",
      "select * from search_hybrid_knowledge('example',null)", 'select * from experts',
      'select * from consultation_versions', 'select * from chunks', 'select purge_patient_retention()',
      'select purge_knowledge_retention()', "select change_patient(null,'delete',null,null)"]) {
      await assert.rejects(sql(query), /permission denied/);
    }
  }
  await db.exec('set role service_role');
  await assert.rejects(stage({ chunks: undefined }));
  await assert.rejects(stage({ url: 'https://example.org/bad', chunks: [chunk, { ...chunk, ordinal: 1, embedding: [1] }] }));
  assert.equal((await sql('select * from documents')).length, 0);
  const id = await stage({});
  await assert.rejects(stage({}));
  assert.deepEqual(await sql(`select status,topic,source_text,actor,version_no,trashed_at,start_offset,end_offset,section from document_versions v join chunks c on c.version_id=v.id where v.id=$1`, id),
    [{ status: 'pending', topic: 'test', source_text: body, actor: 'admin', version_no: 1, trashed_at: null, start_offset: 0, end_offset: body.length, section: 'intro' }]);
  await assert.rejects(manage(id, 'promote'));
  await assert.rejects(manage(id, undefined));
  await manage(id, 'delete');
  const state = vid => sql('select version_no,status,trashed_at is not null as trash from document_versions where id=$1',vid);
  assert.deepEqual(await state(id), [{version_no:1,status:'withdrawn',trash:true}]);
  await assert.rejects(manage(id,'delete'));
  await assert.rejects(manage(id,'archive'));
  await manage(id,'restore');
  assert.deepEqual(await state(id), [{version_no:1,status:'pending',trash:false}]);
  const archived = await stage({digest:'archive'});
  await manage(archived, 'archive');
  await manage(archived, 'delete');
  const search = () => sql("select version_id from search_expert_knowledge('example')");
  const hybrid = (text, embedding = chunk.embedding) =>
    sql('select version_id from search_hybrid_knowledge($1,$2)', text, embedding === null ? null : JSON.stringify(embedding));
  const [{ id: documentId }] = await sql('select id from documents');
  const first = await stage({ digest: 'first' });
  const replacement = await stage({ digest: 'replacement' });
  const [{ id: empty }] = await sql(`insert into document_versions(document_id,title,author,version_no,digest)
    values($1,'Empty','Tester',100,'empty') returning id`, documentId);
  const other = await stage({ url: 'https://example.org/other' });
  assert.deepEqual(await search(), []);
  assert.deepEqual(await hybrid('example',null), []);
  await approve(first, documentId);
  assert.deepEqual(await hybrid('example',null), [{version_id:first}]);
  assert.deepEqual(await search(), [{ version_id: first }]);
  assert.deepEqual(await hybrid('unrelated'), [{version_id:first}]);
  assert.deepEqual(await hybrid('example'), [{version_id:first}]);
  const opposite = chunk.embedding.map(x => -x);
  assert.deepEqual(await hybrid('unrelated', opposite), []);
  assert.deepEqual(await hybrid('example', opposite), [{version_id:first}]);

  for (const key of ['reviewed', 'adultScope', 'qualityOk', 'noConflict']) {
    for (const value of [undefined, null, 'true', false, 1]) {
      await assert.rejects(approve(replacement, documentId, { [key]: value }), /Invalid/);
    }
  }
  await assert.rejects(approve(replacement, documentId, { action: 'archive' }), /Invalid/);
  await assert.rejects(approve(replacement, documentId, { actor: ' \t' }), /Invalid/);
  for (const invalid of [first, archived, other]) {
    await assert.rejects(approve(invalid, documentId), /Complete pending version required/);
  }
  await assert.rejects(approve(empty, documentId), /Evidence chunks required/);
  assert.deepEqual(await search(), [{ version_id: first }]);
  const audit = async id => (await sql('select reviewed_by, reviewed_at, actor from document_versions where id=$1', id))[0];
  const before = await audit(first);
  assert.equal(before.reviewed_by, 'reviewer');
  assert.ok(before.reviewed_at instanceof Date);
  assert.equal(before.actor, 'admin');

  await approve(replacement, documentId, { action: 'approve', actor: 'second reviewer' });
  assert.deepEqual(await search(), [{ version_id: replacement }]);
  assert.deepEqual(await audit(first), before);
  assert.deepEqual(await sql('select status,obsolete_at is not null as marked,trashed_at from document_versions where id=$1', first),
    [{ status: 'withdrawn', marked: true, trashed_at: null }]);
  await sql('select purge_knowledge_retention()');
  assert.equal((await sql('select id from document_versions where id=$1', first)).length, 1);
  const deletedVersion = await stage({ digest: 'trash-version' });
  await manage(deletedVersion, 'delete');
  await sql("update document_versions set trashed_at=now()-interval '7 days' where id=$1", deletedVersion);
  await sql('select purge_knowledge_retention()');
  assert.deepEqual(await sql('select id from document_versions where id=$1 union all select id from chunks where version_id=$1', deletedVersion), []);
  assert.deepEqual(await hybrid('example'), [{version_id:replacement}]);
  await sql("update document_versions set obsolete_at=now()-interval '8 days' where id=$1",first);
  await sql('select purge_knowledge_retention()');
  assert.deepEqual(await state(first), [{version_no:3,status:'withdrawn',trash:false}]);
  assert.equal((await state(await stage({digest:'next'})))[0].version_no,6);
  await manage(replacement, 'archive');
  assert.deepEqual(await search(), []);
  assert.deepEqual(await sql('select status,body,reviewed_by from document_versions v join chunks c on v.id=c.version_id where v.id=$1', replacement),
    [{ status: 'withdrawn', body, reviewed_by: 'second reviewer' }]);
  const sparse = await stage({url:'',author:undefined});
  const [{document_id: sparseDoc}] = await sql('select document_id from document_versions where id=$1',sparse);
  await assert.rejects(approve(sparse,sparseDoc), /Source URL or original file/);
  await sql("update documents set url='https://example.org/sparse' where id=$1",sparseDoc);
  await approve(sparse,sparseDoc);
  await manage(sparse,'archive');
  const bytes = Buffer.from([0, 244, 1, 255]);
  const upload = async (digest, encoded=bytes.toString('base64')) => (await sql(
    'select stage_admin_original($1,$2,$3) as id', {...doc,url:'',digest}, 'gốc.pdf',encoded))[0].id;
  await assert.rejects(upload('oversized', Buffer.alloc(10485761).toString('base64')), /Invalid original size|check constraint/);
  await assert.rejects(upload('empty-original', ''), /check constraint/);
  assert.deepEqual(await sql("select id from document_versions where digest='empty-original'"), []);
  assert.deepEqual(await sql("select id from document_versions where digest='oversized'"), []);
  const original = await upload('original');
  const [{document_id: localDoc,filename,hex}] = await sql("select document_id,filename,encode(bytes,'hex') as hex from knowledge_originals where version_id=$1",original);
  assert.equal(filename,'gốc.pdf');
  assert.equal(hex,bytes.toString('hex'));
  const edited = await stage({url:'',documentId:localDoc,digest:'local-edit'});
  await approve(edited,localDoc);
  assert.deepEqual(await search(),[{version_id:edited}]);
  await manage(original,'delete');
  await sql('select purge_knowledge_retention()');
  assert.equal((await sql('select filename from knowledge_originals where version_id=$1',original)).length,1);
  await sql("update document_versions set trashed_at=now()-interval '7 days' where id=$1",original);
  await assert.rejects(manage(original,'restore'), /Version unavailable/);
  await sql('select purge_knowledge_retention()');
  assert.deepEqual(await state(original), []);
  assert.deepEqual(await sql("select filename,encode(bytes,'hex') as hex from knowledge_originals where version_id=$1",edited), [{filename,hex}]);
  assert.deepEqual(await search(), [{version_id:edited}]);
  await manage(edited,'delete');
  assert.deepEqual(await search(), []);
  await manage(edited,'restore');
  assert.deepEqual(await search(), []);
  assert.deepEqual(await state(edited), [{version_no:2,status:'pending',trash:false}]);
  await approve(edited,localDoc);
  assert.deepEqual(await search(), [{version_id:edited}]);
  await manage(edited,'delete');
  await sql("update document_versions set trashed_at=now()-interval '7 days' where id=$1",edited);
  await sql('select purge_knowledge_retention()');
  assert.deepEqual(await sql('select id from document_versions where id=$1 union all select id from chunks where version_id=$1',edited),[]);
  assert.deepEqual(await sql('select filename from knowledge_originals where document_id=$1',localDoc),[]);
  await sql("insert into experts(email,user_id) values ('first@example.test',$1),('second@example.test',$2)", firstExpert, secondExpert);
  const [{id: patient}] = await sql("select change_patient($1,'create',null,null,$1,'Synthetic case','Old note',current_date) id", firstExpert);
  const assignedTo = async who => {
    await sql("select set_config('test.uid',$1,false)", who);
    await db.exec('set role authenticated');
    try {
      await assert.rejects(sql('select * from patient_versions'), /permission denied/);
      await assert.rejects(sql('select * from assigned_patients($1,$2,true)',who,patient), /permission denied/);
    } finally { await db.exec('set role service_role'); }
    return sql('select note from assigned_patients($1,$2,true)',who,patient);
  };
  assert.deepEqual(await assignedTo(firstExpert), [{note:'Old note'}]);
  assert.deepEqual(await assignedTo(secondExpert), []);
  await sql("select change_patient($1,'edit',$2,updated_at,$3,'Synthetic case','New note',current_date) from patients where id=$2", firstExpert, patient, secondExpert);
  assert.deepEqual(await assignedTo(firstExpert), []);
  assert.deepEqual(await assignedTo(secondExpert), [{note:'New note'}]);
  await sql('select purge_patient_retention()');
  await sql("select change_patient($1,'edit',$2,updated_at,$3,'Synthetic case','Earlier visit',current_date-1) from patients where id=$2", firstExpert, patient, secondExpert);
  const history = [{note:'New note'}, {note:'Earlier visit'}];
  assert.deepEqual(await assignedTo(secondExpert), history);
  assert.deepEqual(await assignedTo(firstExpert), []);
  assert.equal((await sql('select * from patient_versions where patient_id=$1',patient)).length,3);
  await db.exec('reset role; update consultation_versions set expires_at=now() where expires_at is not null; set role service_role');
  await sql('select purge_patient_retention()');
  assert.deepEqual(await sql('select note from patient_versions where patient_id=$1 order by note_date desc',patient), history);
  await sql("select change_patient($1,'delete',$2,updated_at) from patients where id=$2",firstExpert,patient);
  assert.deepEqual(await assignedTo(secondExpert), []);
  await sql("select change_patient($1,'restore',$2,updated_at) from patients where id=$2",firstExpert,patient);
  assert.deepEqual(await assignedTo(secondExpert), history);
  await sql("select change_patient($1,'delete',$2,updated_at) from patients where id=$2",firstExpert,patient);
  await db.exec("reset role; update patients set deleted_at=now()-interval '7 days'; set role service_role");
  await sql('select purge_patient_retention()');
  for (const table of ['patients','consultations','consultation_versions']) assert.deepEqual(await sql(`select id from ${table}`), []);
  console.log('Baseline B: access, evidence, hybrid retrieval, consultations and retention passed');
} finally { await db.close(); }