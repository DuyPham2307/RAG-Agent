begin;
create table if not exists public.patients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 160),
  assigned_expert_id uuid references public.experts(user_id) on delete set null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create table public.consultations (
 id uuid primary key default gen_random_uuid(), patient_id uuid not null references public.patients on delete cascade,
 note_date date not null, unique(patient_id,note_date)
);
create table public.consultation_versions (
 id uuid primary key default gen_random_uuid(), consultation_id uuid not null references public.consultations on delete cascade,
 note text not null check(length(trim(note)) between 1 and 12000), attachment text check(length(attachment)<=350000),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), expires_at timestamptz
);
create unique index consultation_current on public.consultation_versions(consultation_id) where expires_at is null;
create index consultation_versions_lookup on public.consultation_versions(consultation_id);
alter table public.consultations enable row level security;
alter table public.consultation_versions enable row level security;
revoke all on public.consultations, public.consultation_versions from public,anon,authenticated;
grant select on public.consultations,public.consultation_versions to service_role;
create view public.patient_versions with (security_invoker=true) as
 select v.id,c.patient_id,c.note_date,v.note,v.attachment,v.created_by,v.created_at,v.expires_at
 from public.consultations c join public.consultation_versions v on v.consultation_id=c.id;
revoke all on public.patient_versions from public,anon,authenticated;
grant select on public.patient_versions to service_role;
-- PostgREST computed relationship for the existing admin query.
create function public.patient_versions(p public.patients) returns setof public.patient_versions
language sql stable set search_path='' as $$select * from public.patient_versions v where v.patient_id=p.id$$;
revoke all on function public.patient_versions(public.patients) from public,anon,authenticated;
grant execute on function public.patient_versions(public.patients) to service_role;
create index if not exists patients_assigned_idx on public.patients(assigned_expert_id) where deleted_at is null;
alter table public.patients enable row level security;
revoke all on public.patients, public.patient_versions from public, anon, authenticated;
create or replace function public.purge_patient_retention()
returns bigint language plpgsql security definer set search_path = '' as $$
declare removed bigint;
begin
  delete from public.consultation_versions where expires_at <= now();
  get diagnostics removed = row_count;
  delete from public.patients where deleted_at <= now() - interval '7 days';
  return removed;
end;
$$;
revoke all on function public.purge_patient_retention() from public, anon, authenticated;
grant execute on function public.purge_patient_retention() to service_role;
grant select on public.patients, public.patient_versions to service_role;
create table public.patient_chunks (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.consultation_versions on delete cascade,
  source text not null check(source in ('note','attachment')),
  body text not null, embedding extensions.vector(1536),
  ordinal bigint not null, unique(version_id,source,ordinal)
);
alter table public.patient_chunks enable row level security;
revoke all on public.patient_chunks from public,anon,authenticated;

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

-- Trusted backend supplies the verified actor. Recheck membership on every read.
create function public.assigned_patients(p_actor uuid,p_case uuid default null,p_content boolean default false)
returns table(id uuid,assigned_expert_id uuid,version_id uuid,note_date date,note text,attachment text)
language sql stable security definer set search_path='' as $$
  select p.id,p.assigned_expert_id,v.id,v.note_date,case when p_content then v.note end,
    case when p_content then v.attachment end
  from public.patients p join public.experts e on e.user_id=p.assigned_expert_id
  join public.patient_versions v on v.patient_id=p.id and v.expires_at is null
  where e.active and e.user_id=p_actor and p.deleted_at is null and (p_case is null or p.id=p_case)
    and (p_content or not exists (select 1 from public.consultations c where c.patient_id=p.id and c.note_date>v.note_date))
  order by p.updated_at desc, v.note_date desc
$$;
revoke all on function public.assigned_patients(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.assigned_patients(uuid,uuid,boolean) to service_role;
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
commit;