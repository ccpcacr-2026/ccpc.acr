-- Announcements addressed by session, then class+section, and the two functions the devices call
-- (they did not come over to the self-hosted server).
alter table public.announcements add column if not exists target_session text;
alter table public.announcements add column if not exists target_classes text[]; -- 'Class-Section'; {} = every class; null = old row

-- p_device_id: a terminal's hash (the terminal asks) or its name (its paired display asks).
create or replace function public.get_pending_announcements(p_device_id text)
returns table (id bigint, title text, file_url text)
language sql stable as $$
  with dev as (
    select d.* from student.device_health d
    where d.device_hash = p_device_id
       or coalesce(nullif(d.device_name_by_system, ''), nullif(d.device_name, ''), d.device_hash) = p_device_id
    order by (d.device_hash = p_device_id) desc, d.created_at desc
    limit 1
  ), classes as (
    select replace(assigned_class, '~', '-') || '-' || replace(assigned_section, '~', '-') as key, nullif(assigned_session, '') as ses
      from dev where coalesce(assigned_class, '') <> '' and coalesce(assigned_section, '') <> ''
    union all
    select replace(split_part(trim(e), '-', 1), '~', '-') || '-' || replace(split_part(trim(e), '-', 2), '~', '-'),
           coalesce(nullif(replace(split_part(trim(e), '-', 4), '~', '-'), ''), nullif(dev.assigned_session, ''))
      from dev, unnest(string_to_array(coalesce(dev.assigned_extra_classes, ''), ',')) e
      where split_part(trim(e), '-', 2) <> ''
  )
  select a.id, a.title, a.file_url
  from public.announcements a
  where a.active and a.announcement_type = 'device' and (a.play_at is null or a.play_at <= now())
    and case
      when a.target_classes is null then a.target_devices && array['All', p_device_id,
             (select coalesce(nullif(device_name_by_system, ''), nullif(device_name, ''), device_hash) from dev)]
      when cardinality(a.target_classes) = 0 then a.target_session is null
             or exists (select 1 from classes c where c.ses is null or c.ses = a.target_session)
      else exists (select 1 from classes c where c.key = any (a.target_classes)
             and (a.target_session is null or c.ses is null or c.ses = a.target_session))
    end
  order by a.id desc
  limit 20
$$;

create or replace function public.mark_announcement_played(p_announcement_id bigint, p_device_name text)
returns void language sql as $$
  update public.announcements set played_by = played_by || to_jsonb(p_device_name)
  where id = p_announcement_id and not played_by ? p_device_name
$$;

revoke all on function public.get_pending_announcements(text), public.mark_announcement_played(bigint, text) from public, anon, authenticated;
grant execute on function public.get_pending_announcements(text), public.mark_announcement_played(bigint, text) to service_role;
notify pgrst, 'reload schema';
