import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
const load = createRequire(resolve(process.argv[2] ?? '.', 'local.cjs'));
const { PGlite } = load('@electric-sql/pglite');
const { vector } = load('@electric-sql/pglite-pgvector');
const db = new PGlite({extensions:{vector}});
const sql = async (q,...args) => (await db.query(q,args)).rows;
try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; grant usage on schema auth to authenticated;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$`);
  for (const name of ['001_access','002_knowledge','003_patients']) await db.exec(await readFile(new URL(`../supabase/migrations/${name}.sql`,import.meta.url),'utf8'));
  const a=crypto.randomUUID(), b=crypto.randomUUID();
  await sql('insert into auth.users values ($1),($2)',a,b);
  await sql("insert into experts(email,user_id) values ('a@example.test',$1),('b@example.test',$2)",a,b);
  const x=Array(1536).fill(0); x[0]=1;
  const y=Array(1536).fill(0); y[1]=1;
  const search=(actor,text='summary',v=null,id=null)=>sql('select * from search_patient_evidence($1,$2,$3,$4)',actor,id,text,v && JSON.stringify(v));
  for(const role of ['anon','authenticated']) {
    await db.exec(`set role ${role}`);
    await assert.rejects(search(a),/permission denied/);
  }
  await db.exec('set role service_role');
  const [{id}]=await sql("select change_patient($1,'create',null,null,$1,'Synthetic','obsolete',current_date,'report',false,$2) id",a,JSON.stringify([{source:'note',body:'obsolete',embedding:x},{source:'attachment',body:'report',embedding:y}]));
  assert.equal((await search(a,'unrelated',y,id))[0].source,'attachment');
  await sql("select change_patient($1,'edit',$2,updated_at,$3,'Synthetic','updated',current_date,null,false,$4) from patients where id=$2",a,id,b,JSON.stringify([{source:'note',body:'updated',embedding:x}]));
  await sql("select change_patient($1,'edit',$2,updated_at,$3,'Synthetic','earlier',current_date-1) from patients where id=$2",a,id,b);
  assert.deepEqual(await search(a),[]);
  assert.deepEqual(await search(b,'obsolete'),[]);
  assert.equal((await search(b,'unrelated',y))[0].body,'report');
  assert.equal((await search(b,'earlier'))[0].body,'earlier');
  assert.equal(new Set((await search(b,'tóm tắt')).map(c=>c.version_id)).size,2);
  console.log('Patient RAG passed');
} catch(e) { console.error(e.message,e.detail); process.exitCode=1; } finally { await db.close(); }
