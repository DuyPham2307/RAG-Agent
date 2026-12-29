begin;
lock table public.documents, public.document_versions, public.consultation_versions in share row exclusive mode;
alter table public.documents add column last_version_no integer not null default 0;
alter table public.document_versions add column version_no integer, add column trashed_at timestamptz;
with numbered as (select id,row_number() over(partition by document_id order by created_at,id) as n from public.document_versions)
update public.document_versions v set version_no=n.n from numbered n where n.id=v.id;
update public.documents d set last_version_no=(select max(v.version_no) from public.document_versions v where v.document_id=d.id) where exists(select 1 from public.document_versions v where v.document_id=d.id);
alter table public.document_versions alter column version_no set not null, add unique(document_id,version_no), add check(version_no>0), add check(trashed_at is null or status='withdrawn');
-- Keep legacy metadata to preserve existing values; new writes no longer require it.
alter table public.document_versions alter column published drop not null, alter column rights drop not null, alter column expires_at drop not null;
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
create or replace function public.mark_knowledge_obsolete() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
  if old.status = 'approved' and new.status = 'withdrawn' and new.trashed_at is null then
    new.obsolete_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists mark_knowledge_obsolete on public.document_versions;
create trigger mark_knowledge_obsolete before update of status on public.document_versions
for each row execute function public.mark_knowledge_obsolete();

-- Remove pre-lifecycle document-wide RPCs and any existing grants.
drop function if exists public.delete_admin_document(jsonb);
drop function if exists public.restore_admin_document(jsonb);

create or replace function public.purge_knowledge_retention() returns void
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
create table public.patient_chunks (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.consultation_versions on delete cascade,
  source text not null check(source in ('note','attachment')),
  body text not null, embedding extensions.vector(1536),
  ordinal bigint not null, unique(version_id,source,ordinal)
);
alter table public.patient_chunks enable row level security;
revoke all on public.patient_chunks from public,anon,authenticated;

drop function public.change_patient(uuid,text,uuid,timestamptz,uuid,text,text,date,text,boolean);
create function public.change_patient(p_actor uuid,p_action text,p_id uuid,p_expected timestamptz,
  p_expert uuid default null,p_name text default null,p_note text default null,p_date date default null,
  p_file text default null,p_clear boolean default false,p_chunks jsonb default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare previous_file text; visit uuid; prior_id uuid; new_id uuid;
begin
  if p_action='create' then
    insert into public.patients(name,created_by) values(p_name,p_actor) returning id into p_id;
  else
    perform 1 from public.patients where id=p_id and updated_at=p_expected and
      (deleted_at is null and p_action in ('edit','delete') or
       deleted_at > now()-interval '7 days' and p_action='restore') for update;
    if not found then raise exception 'Invalid or stale case'; end if;
  end if;
  if p_action in ('delete','restore') then
    update public.patients set deleted_at=case when p_action='delete' then now() end,
      updated_at=clock_timestamp() where id=p_id;
    return p_id;
  end if;
  if p_expert is not null then
    perform 1 from public.experts where user_id=p_expert and active for share;
    if not found then raise exception 'Unavailable expert'; end if;
  end if;
  update public.patients set name=p_name,assigned_expert_id=p_expert,updated_at=clock_timestamp() where id=p_id;
  -- ponytail: legacy form identifies visits by date; use visit IDs for multiple visits per day.
  insert into public.consultations(patient_id,note_date) values(p_id,p_date)
    on conflict(patient_id,note_date) do nothing;
  select id into visit from public.consultations where patient_id=p_id and note_date=p_date;
  update public.consultation_versions set expires_at=now()+interval '7 days'
    where consultation_id=visit and expires_at is null returning attachment,id into previous_file,prior_id;
  insert into public.consultation_versions(consultation_id,note,created_by,attachment)
    values(visit,p_note,p_actor,coalesce(p_file,case when not p_clear then previous_file end)) returning id into new_id;
  if p_chunks is null then
    insert into public.patient_chunks(version_id,source,body,ordinal)
      select new_id,'note',p_note,1
      union all select new_id,'attachment',p_file,1 where nullif(btrim(p_file),'') is not null;
  else
    insert into public.patient_chunks(version_id,source,body,embedding,ordinal)
      select new_id,c->>'source',c->>'body',(c->>'embedding')::extensions.vector,n
      from jsonb_array_elements(p_chunks) with ordinality as t(c,n);
  end if;
  if p_file is null and not p_clear then
    insert into public.patient_chunks(version_id,source,body,embedding,ordinal)
      select new_id,source,body,embedding,ordinal from public.patient_chunks
      where version_id=prior_id and source='attachment';
  end if;
  return p_id;
end;
$$;
revoke all on function public.change_patient from public,anon,authenticated;
grant execute on function public.change_patient to service_role;

insert into public.patient_chunks(version_id,source,body,ordinal)
select v.id, t.source, substring(t.body from i for 1500), 1+(i-1)/1500
from public.consultation_versions v cross join lateral (values ('note',v.note),('attachment',v.attachment)) t(source,body)
cross join lateral generate_series(1,length(t.body),1500) i
where v.expires_at is null and btrim(substring(t.body from i for 1500)) <> '';
create function public.search_patient_evidence(p_actor uuid,p_case uuid,query_text text,query_vector extensions.vector)
returns table(id uuid,patient_id uuid,patient_name text,version_id uuid,note_date date,source text,body text,ordinal bigint)
language sql stable security definer set search_path='' as $$
  with q as (
    select nullif(regexp_replace(lower(coalesce(query_text,'')), '[^[:alnum:]]+', ' ', 'g'), '') as raw
  ), terms as (
    select array(select distinct term from regexp_split_to_table(btrim(raw), ' +') as term where length(term)>2) as words,
      coalesce(btrim(raw) ~ '(^| )(summary|summarize|summarise|tóm tắt|tổng quan)( |$)',false) as overview
    from q
  ), scored as (
    select ch.id,p.id as patient_id,p.name,v.id as version_id,c.note_date,ch.source,ch.body,ch.ordinal,
      t.overview,
      (select count(*) from unnest(t.words) w where strpos(lower(ch.body),w)>0) as lexical,
      case when extensions.vector_dims(query_vector)=1536 then
        greatest(0,1-(ch.embedding operator(extensions.<=>) query_vector)) else 0 end as semantic
    from public.patients p
    join public.experts e on e.user_id=p.assigned_expert_id and e.active
    join public.consultations c on c.patient_id=p.id
    join public.consultation_versions v on v.consultation_id=c.id and v.expires_at is null
    join public.patient_chunks ch on ch.version_id=v.id
    cross join terms t
    where e.user_id=p_actor and p.deleted_at is null and (p_case is null or p.id=p_case)
  ), ranked as (
    select *, row_number() over(partition by version_id order by
      case when overview then (source='note')::int else 0 end desc,
      lexical desc,semantic desc,ordinal,id) as visit_rank
    from scored where lexical>0 or semantic>0 or overview
  )
  select id,patient_id,name,version_id,note_date,source,body,ordinal from ranked
  order by case when overview then visit_rank else 0 end,
    ((case when lexical>0 then 1.0 else 0 end)+semantic) desc,
    lexical desc,visit_rank,note_date desc,id
  limit 24
$$;
revoke all on function public.search_patient_evidence(uuid,uuid,text,extensions.vector) from public,anon,authenticated;
grant execute on function public.search_patient_evidence(uuid,uuid,text,extensions.vector) to service_role;
create or replace function public.search_expert_knowledge(query_text text)
returns table(id uuid, version_id uuid, title text, topic text, url text, body text)
language sql stable security definer set search_path = pg_catalog as $$
  select c.id, v.id, v.title, v.topic, d.url, c.body
  from public.chunks c join public.document_versions v on v.id = c.version_id
  join public.documents d on d.id = v.document_id
  cross join (select plainto_tsquery('simple', left(query_text, 240)) as query) q
  where not d.withdrawn and d.trashed_at is null and v.status = 'approved'
    and v.quality_ok and v.adult_scope and not v.conflicted
    and v.trashed_at is null
    and (c.terms @@ q.query or to_tsvector('simple', v.title || ' ' || coalesce(v.topic, '')) @@ q.query)
  order by ts_rank(c.terms, q.query) desc, c.id limit 12;
$$;

revoke all on function public.search_expert_knowledge(text) from public, anon, authenticated;
grant execute on function public.search_expert_knowledge(text) to service_role;

drop function public.search_hybrid_knowledge(text,extensions.vector);
create function public.search_hybrid_knowledge(query_text text, query_vector extensions.vector)
returns table(id uuid, version_id uuid, title text, topic text, url text, body text,
  section text, start_offset integer, end_offset integer, ordinal integer)
language sql stable set search_path=pg_catalog,extensions as $$
  with semantic as (
    select c.id, v.id as version_id, v.title, v.topic, d.url, c.body,
      row_number() over(order by c.embedding <=> query_vector,c.id) as rank
    from public.chunks c join public.document_versions v on v.id=c.version_id
    join public.documents d on d.id=v.document_id
    where query_vector is not null and not d.withdrawn and d.trashed_at is null
      and v.status='approved' and v.quality_ok and v.adult_scope and not v.conflicted
      and v.trashed_at is null
      and c.embedding <=> query_vector < 0.62
    order by rank limit 12
  ), lexical as (
    select l.*, l.ordinality as rank from public.search_expert_knowledge(query_text) with ordinality l
  )
  select coalesce(l.id,s.id),coalesce(l.version_id,s.version_id),coalesce(l.title,s.title),
    coalesce(l.topic,s.topic),coalesce(l.url,s.url),coalesce(l.body,s.body),
    c.section,c.start_offset,c.end_offset,c.ordinal
  from lexical l full join semantic s using(id)
  join public.chunks c on c.id=coalesce(l.id,s.id)
  order by coalesce(1.0/(60+l.rank),0)+coalesce(1.0/(60+s.rank),0) desc,coalesce(l.id,s.id)
  limit 12;
$$;
revoke all on function public.search_hybrid_knowledge(text,extensions.vector) from public,anon,authenticated;
grant execute on function public.search_hybrid_knowledge(text,extensions.vector) to service_role;
notify pgrst, 'reload schema';
commit;
