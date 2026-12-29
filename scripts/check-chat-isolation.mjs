import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

// Pass the absolute entry point of a locally installed PGlite package.
const {PGlite}=await import(pathToFileURL(process.argv[2]).href);
const db=new PGlite();
const a='00000000-0000-4000-8000-000000000001';
const b='00000000-0000-4000-8000-000000000002';
const c='00000000-0000-4000-8000-000000000003';
try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to authenticated;`);
  for(const file of ['001_core.sql','003_privacy_hardening.sql','005_history_visibility.sql']) {
    const sql=await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8');
    // gen_random_uuid is built into PostgreSQL; pgcrypto is not needed for this test.
    await db.exec(sql.replace('create extension if not exists pgcrypto;',''));
  }
  await db.exec(`insert into auth.users values ('${a}'),('${b}'); update public.profiles set adult=true,history=true;
    insert into public.conversations(id,user_id) values ('${c}','${a}');
    set role service_role; select public.save_chat_turn('${a}','${c}','synthetic question','synthetic answer','[]'); reset role;
    set role authenticated; set request.jwt.claim.sub='${a}';`);
  const count=async table=>(await db.query(`select count(*)::int n from public.${table}`)).rows[0].n;
  assert.equal(await count('conversations'),1);
  assert.equal(await count('messages'),2);
  await db.exec(`set request.jwt.claim.sub='${b}';`);
  assert.equal(await count('conversations'),0);
  assert.equal(await count('messages'),0);
  await db.exec(`set request.jwt.claim.sub='${a}'; update public.profiles set history=false where id='${a}';`);
  assert.equal(await count('messages'),0,'history off must hide saved messages');
  assert.equal(await count('conversations'),0,'history off must hide conversation metadata');
  console.log('PASS: owner read, account isolation, history-off visibility');
} finally { await db.close(); }
