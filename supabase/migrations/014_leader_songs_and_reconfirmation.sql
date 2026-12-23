-- 1) Leaders can add and edit songs (deleting songs stays with administrators).
-- 2) Changing the date or time of an upcoming service asks its team to confirm again.
-- Apply once in the Supabase SQL Editor (as postgres), after 009. Existing data is kept:
-- no answer already given changes when this file runs.
begin;

-- Same function as in 001; only the permission check changed.
create or replace function public.save_song(p_song jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_song_id uuid;
  tag jsonb;
begin
  if jsonb_typeof(p_song) is distinct from 'object' or jsonb_typeof(p_song->'tagIds') is distinct from 'array' then
    raise exception 'Informe uma música e uma lista de etiquetas válidas.' using errcode = '22023';
  end if;
  v_song_id := (p_song->>'id')::uuid;
  if v_song_id is null then raise exception 'Informe o identificador da música.' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('song:' || v_song_id::text, 0));
  if not exists (select 1 from public.profiles where id = auth.uid() and approved and role in ('admin', 'leader')) then
    raise exception 'Somente líderes ou administradores aprovados podem salvar músicas.' using errcode = '42501';
  end if;
  insert into public.songs(id, title, artist, original_key, church_key, content, youtube_url, notes)
  values (v_song_id, btrim(p_song->>'title'), btrim(p_song->>'artist'), p_song->>'originalKey', p_song->>'churchKey',
    coalesce(p_song->>'content', ''), btrim(coalesce(p_song->>'youtubeUrl', '')), coalesce(p_song->>'notes', ''))
  on conflict (id) do update set title = excluded.title, artist = excluded.artist, original_key = excluded.original_key,
    church_key = excluded.church_key, content = excluded.content, youtube_url = excluded.youtube_url, notes = excluded.notes;
  delete from public.song_tags where public.song_tags.song_id = v_song_id;
  for tag in select value from jsonb_array_elements(p_song->'tagIds') loop
    if jsonb_typeof(tag) is distinct from 'string' then
      raise exception 'Etiqueta inválida.' using errcode = '22023';
    end if;
    insert into public.song_tags(song_id, tag_id) values(v_song_id, (tag #>> '{}')::uuid);
  end loop;
end;
$$;
revoke all on function public.save_song(jsonb) from public, anon, authenticated;
grant execute on function public.save_song(jsonb) to authenticated;

-- True when the person had already been told about the service and its date or time changed.
alter table public.assignments add column if not exists rescheduled boolean not null default false;

-- A changed person or function is a new invitation: answer and notice start over.
create or replace function public.reset_assignment_status() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.person_id is distinct from old.person_id or new.function is distinct from old.function then
    new.status := 'pending'; new.status_note := ''; new.notified_at := null; new.rescheduled := false;
  end if;
  return new;
end;
$$;
revoke all on function public.reset_assignment_status() from public, anon, authenticated;

-- Everyone answers again, including who had declined: the new date may work for them.
-- Correcting the date of a service that already happened asks nobody.
create or replace function public.ask_confirmation_again() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.assignments set status = 'pending', status_note = '',
    rescheduled = rescheduled or notified_at is not null, notified_at = null
    where service_id = new.id;
  return null;
end;
$$;
revoke all on function public.ask_confirmation_again() from public, anon, authenticated;
drop trigger if exists services_ask_confirmation_again on public.services;
create trigger services_ask_confirmation_again after update on public.services
for each row when ((new.date is distinct from old.date or new.time is distinct from old.time)
  and new.date >= (now() at time zone 'America/Sao_Paulo')::date)
execute function public.ask_confirmation_again();

-- Same function as in 009, plus "rescheduled" so the notice can say what happened.
-- A new result column needs the function to be created again.
drop function if exists public.claim_assignment_notifications(uuid);
create function public.claim_assignment_notifications(p_service_id uuid)
returns table(person_id uuid, person_name text, functions text[], email text, subscriptions jsonb,
  service_id uuid, service_date date, service_time time, service_type text, rescheduled boolean)
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and approved and role in ('admin', 'leader')) then
    raise exception 'Apenas líderes e administradores enviam avisos de escala.' using errcode = '42501';
  end if;
  return query
  with claimed as (
    update public.assignments a set notified_at = now()
    from public.services s
    where a.service_id = p_service_id and s.id = a.service_id and a.notified_at is null and a.status = 'pending'
      and s.date >= (now() at time zone 'America/Sao_Paulo')::date
    returning a.person_id, a.function, a.position, a.rescheduled
  )
  select p.id, p.name, array_agg(c.function order by c.position),
    coalesce(nullif(p.email, ''), (select u.email from public.profiles pr join auth.users u on u.id = pr.id
      where pr.person_id = p.id and pr.approved limit 1), '')::text,
    coalesce((select jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth', ps.auth))
      from public.push_subscriptions ps join public.profiles pr on pr.id = ps.user_id
      where pr.person_id = p.id and pr.approved), '[]'::jsonb),
    s.id, s.date, s.time, s.type, bool_or(c.rescheduled)
  from claimed c join public.people p on p.id = c.person_id join public.services s on s.id = p_service_id
  group by p.id, p.name, p.email, s.id, s.date, s.time, s.type;
end;
$$;
revoke all on function public.claim_assignment_notifications(uuid) from public, anon, authenticated;
grant execute on function public.claim_assignment_notifications(uuid) to authenticated;

commit;
