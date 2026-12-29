begin;
create function public.search_expert_knowledge(query_text text)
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
commit;
