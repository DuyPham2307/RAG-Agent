begin;
create schema if not exists extensions;
grant usage on schema extensions to service_role;
create extension if not exists vector with schema extensions;
create table public.documents (
 id uuid primary key default gen_random_uuid(), url text unique check(url ~ '^https://[^[:space:]@]+$'), withdrawn boolean not null default false, trashed_at timestamptz check (trashed_at is null or withdrawn)
);
alter table public.documents add column last_version_no integer not null default 0;
create table public.document_versions (
 id uuid primary key default gen_random_uuid(), document_id uuid not null references public.documents,
 title text not null, author text not null, digest text not null,
 version_no integer not null check(version_no > 0), unique(document_id,version_no),
 created_at timestamptz not null default now(), status text not null default 'pending' check(status in ('pending','approved','withdrawn')),
 trashed_at timestamptz check(trashed_at is null or status='withdrawn'),
 adult_scope boolean not null default false, quality_ok boolean not null default false, conflicted boolean not null default true,
 obsolete_at timestamptz, topic text, source_text text, actor text, reviewed_by text, reviewed_at timestamptz, unique(document_id,digest)
);
create unique index one_approved on public.document_versions(document_id) where status = 'approved';
create table public.chunks (
 id uuid primary key default gen_random_uuid(), version_id uuid not null references public.document_versions,
 ordinal int not null, body text not null check(length(body) between 10 and 2400), embedding extensions.vector(1536) not null,
 start_offset integer, end_offset integer, section text, check(start_offset >= 0 and end_offset >= start_offset), terms tsvector generated always as (to_tsvector('simple',body)) stored, unique(version_id,ordinal)
);
create index chunk_terms on public.chunks using gin(terms);
alter table public.documents enable row level security;
alter table public.document_versions enable row level security;
alter table public.chunks enable row level security;
revoke all on public.documents,public.document_versions,public.chunks from public,anon,authenticated;
grant select,insert,update on public.documents,public.document_versions,public.chunks to service_role;
create or replace function public.stage_admin_evidence(payload jsonb)
returns uuid
language plpgsql security definer set search_path = pg_catalog, extensions
as $$
declare did uuid; vid uuid; item jsonb; next_no integer;
begin
  if jsonb_typeof(payload) is distinct from 'object'
     or jsonb_typeof(payload->'chunks') is distinct from 'array'
     or jsonb_array_length(payload->'chunks') not between 1 and 64
     or nullif(payload->>'title','') is null
     or nullif(payload->>'digest','') is null or nullif(payload->>'actor','') is null
     or nullif(payload->>'topic','') is null
     or nullif(payload->>'text','') is null
     or nullif(payload->>'url','') is not null and nullif(payload->>'url','') !~ '^https://[^[:space:]]+$'

  then raise exception 'Invalid admin evidence payload'; end if;

  if payload->>'documentId' is not null then
    select id into did from public.documents where id=(payload->>'documentId')::uuid and not withdrawn for update;
  elsif nullif(payload->>'url','') is null then
    insert into public.documents(url) values(null) returning id into did;
  else
    insert into public.documents(url) values(payload->>'url') on conflict(url) do nothing;
    select id into did from public.documents where url=payload->>'url' and not withdrawn for update;
  end if;
  if did is null then raise exception 'Active document required'; end if;
  update public.documents set last_version_no=last_version_no+1 where id=did returning last_version_no into next_no;

  insert into public.document_versions(document_id,title,author,digest,version_no,topic,source_text,actor)
  values(did,payload->>'title',coalesce(payload->>'author',''),
    payload->>'digest',next_no,payload->>'topic',payload->>'text',payload->>'actor')
  returning id into vid;

  for item in select value from jsonb_array_elements(payload->'chunks') loop
    if jsonb_typeof(item) <> 'object' or nullif(item->>'body','') is null
      or item->>'ordinal' is null or item->>'embedding' is null
      or jsonb_typeof(item->'embedding') <> 'array'
      or (item->>'ordinal') !~ '^\d+$'
      or (item->>'start') is not null and (item->>'start') !~ '^\d+$'
      or (item->>'end') is not null and (item->>'end') !~ '^\d+$'
      or (item->>'start') is not null and (item->>'end') is not null
         and (item->>'end')::integer < (item->>'start')::integer
    then raise exception 'Invalid admin chunk'; end if;
    insert into public.chunks(version_id,ordinal,body,embedding,start_offset,end_offset,section)
    values(vid,(item->>'ordinal')::integer,item->>'body',
      (item->'embedding')::text::extensions.vector,
      (item->>'start')::integer,(item->>'end')::integer,item->>'section');
  end loop;
  return vid;
end $$;
create table public.knowledge_originals (
 version_id uuid primary key references public.document_versions(id) on delete cascade,
 document_id uuid not null references public.documents(id),
 filename text not null,
 bytes bytea not null check (octet_length(bytes) between 1 and 10485760)
);
create index on public.knowledge_originals(document_id);
alter table public.knowledge_originals enable row level security;
revoke all on public.knowledge_originals from public, anon, authenticated;
grant select on public.knowledge_originals to service_role;

create or replace function public.stage_admin_original(payload jsonb, filename text, original_base64 text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare vid uuid;
begin
  if original_base64 is null or length(original_base64) > 13981016 then raise exception 'Invalid original size'; end if;
  if filename is null or length(filename) not between 1 and 255 or filename ~ '[[:cntrl:]/\\]' then raise exception 'Invalid original filename'; end if;
  if payload->>'url' is null or btrim(payload->>'url') = '' then payload := jsonb_set(payload,'{url}','null'::jsonb); end if;
  vid := public.stage_admin_evidence(payload);
  insert into public.knowledge_originals(version_id,document_id,filename,bytes)
    select vid, document_id, filename, decode(original_base64,'base64')
    from public.document_versions where id=vid;
  return vid;
end $$;
revoke all on function public.stage_admin_original(jsonb,text,text) from public, anon, authenticated;
grant execute on function public.stage_admin_original(jsonb,text,text) to service_role;

create or replace function public.approve_admin_evidence(payload jsonb)
returns void
language plpgsql security definer set search_path = pg_catalog
as $$
declare
  target_document_id uuid;
  target_version_id uuid;
  actor_value text;
  review_time timestamptz;
begin
  if jsonb_typeof(payload) is distinct from 'object'
     or (payload ? 'action' and payload->'action' is distinct from '"approve"'::jsonb)
     or jsonb_typeof(payload->'versionId') is distinct from 'string'
     or jsonb_typeof(payload->'documentId') is distinct from 'string'
     or jsonb_typeof(payload->'actor') is distinct from 'string'
     or payload->>'actor' !~ '[^[:space:]]'
     or not (payload @> '{"reviewed":true,"adultScope":true,"qualityOk":true,"noConflict":true}'::jsonb)
  then raise exception 'Invalid admin evidence approval payload'; end if;

  target_version_id := (payload->>'versionId')::uuid;
  target_document_id := (payload->>'documentId')::uuid;
  actor_value := btrim(payload->>'actor');

  -- Lock document before versions, as in retention.
  perform 1 from public.documents where id=target_document_id and not withdrawn for update;
  if not found then raise exception 'Active document required'; end if;
  perform 1 from public.document_versions
    where id=target_version_id and document_id=target_document_id and status='pending' and trashed_at is null
    for update;
  if not found then raise exception 'Complete pending version required'; end if;
  perform 1 from public.chunks where version_id=target_version_id and body ~ '[^[:space:]]'
    limit 1 for share;
  if not found then raise exception 'Evidence chunks required'; end if;

  if payload->>'url' is not null then
    update public.documents set url=payload->>'url' where id=target_document_id and url is null;
  end if;
  if not exists(select 1 from public.documents where id=target_document_id and url is not null)
     and not exists(select 1 from public.knowledge_originals where document_id=target_document_id) then
    raise exception 'Source URL or original file required';
  end if;
  update public.document_versions set status='withdrawn'
    where document_id=target_document_id and status='approved';
  review_time := clock_timestamp();
  update public.document_versions
    set status='approved', adult_scope=true, quality_ok=true, conflicted=false,
        reviewed_by=actor_value, reviewed_at=review_time
    where id=target_version_id and document_id=target_document_id and status='pending' and trashed_at is null;
  if not found then raise exception 'Only pending evidence can be approved'; end if;
end $$;

create or replace function public.manage_admin_evidence(payload jsonb)
returns void
language plpgsql security definer set search_path = pg_catalog
as $$
declare vid uuid; action text := payload->>'action';
  actor_value text := btrim(payload->>'actor');
begin
  if jsonb_typeof(payload) is distinct from 'object'
    or action is null or action not in ('archive','delete','restore')
    or jsonb_typeof(payload->'actor') is distinct from 'string' or actor_value !~ '[^[:space:]]'
    or jsonb_typeof(payload->'versionId') is distinct from 'string'
  then raise exception 'Invalid lifecycle payload'; end if;
  vid := (payload->>'versionId')::uuid;
  perform 1 from public.documents d join public.document_versions v on v.document_id=d.id
    where v.id=vid for update of d;
  if not found then raise exception 'Version unavailable'; end if;
  if action='archive' then
    update public.document_versions set status='withdrawn', actor=actor_value
      where id=vid and trashed_at is null and status in ('pending','approved');
  elsif action='delete' then
    update public.document_versions set status='withdrawn', trashed_at=clock_timestamp(), actor=actor_value
      where id=vid and trashed_at is null;
  else
    update public.document_versions set status='pending', trashed_at=null, obsolete_at=null,
      adult_scope=false, quality_ok=false, conflicted=true, reviewed_by=null, reviewed_at=null, actor=actor_value
      where id=vid and trashed_at > clock_timestamp() - interval '7 days';
  end if;
  if not found then raise exception 'Version unavailable for %', action; end if;
end $$;
create function public.mark_knowledge_obsolete() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
  if old.status = 'approved' and new.status = 'withdrawn' and new.trashed_at is null then
    new.obsolete_at := now();
  end if;
  return new;
end;
$$;
create trigger mark_knowledge_obsolete before update of status on public.document_versions
for each row execute function public.mark_knowledge_obsolete();

-- Remove pre-lifecycle document-wide RPCs and any existing grants.
drop function if exists public.delete_admin_document(jsonb);
drop function if exists public.restore_admin_document(jsonb);

create function public.purge_knowledge_retention() returns void
language plpgsql security definer set search_path = pg_catalog as $$
declare did uuid; expired uuid[]; cutoff timestamptz := clock_timestamp() - interval '7 days';
begin
  for did in select d.id from public.documents d where exists (
    select 1 from public.document_versions v where v.document_id=d.id and v.trashed_at <= cutoff
  ) order by d.id for update of d loop
    select array_agg(id) into expired from public.document_versions where document_id=did and trashed_at <= cutoff;
    -- Edits staged without an upload inherit the source file before its owner is purged.
    insert into public.knowledge_originals(version_id,document_id,filename,bytes)
      select v.id,did,o.filename,o.bytes
      from public.document_versions v cross join lateral (
        select k.filename,k.bytes from public.knowledge_originals k
        join public.document_versions source on source.id=k.version_id
        where k.document_id=did and source.version_no <= v.version_no
        order by source.version_no desc limit 1
      ) o
      where v.document_id=did and not (v.id=any(expired))
        and not exists (select 1 from public.knowledge_originals k where k.version_id=v.id);
    delete from public.chunks where version_id=any(expired);
    delete from public.document_versions where id=any(expired);
  end loop;
end;
$$;
revoke all on function public.stage_admin_evidence(jsonb), public.approve_admin_evidence(jsonb), public.manage_admin_evidence(jsonb), public.mark_knowledge_obsolete(), public.purge_knowledge_retention() from public, anon, authenticated;
grant execute on function public.stage_admin_evidence(jsonb), public.approve_admin_evidence(jsonb), public.manage_admin_evidence(jsonb), public.purge_knowledge_retention() to service_role;
commit;
