-- "Forbundet" skal betyde, at Mac'en styrer Spotify, ikke at DJ-siden tilfældigvis er åben i en fane.
drop function public.dj_state(text);
create function public.dj_state(p_token text, p_mac boolean default false) returns jsonb language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
declare ev events; e entries;
begin
  select * into ev from events where dj_token = p_token;
  if ev.id is null then raise exception 'NO_EVENT'; end if;
  if p_mac and (ev.dj_seen_at is null or ev.dj_seen_at < now() - interval '10 seconds') then
    update events set dj_seen_at = now() where id = ev.id; end if;
  select * into e from entries where id = ev.current_entry;
  return jsonb_build_object('event', event_public(ev), 'music_started_at', ev.music_started_at,
    'music_elapsed_ms', ev.music_elapsed_ms, 'music_seconds', ev.music_seconds,
    'queue', case when ev.current_queue is null then null else queue_public(ev.id, ev.current_queue) end,
    'entry', case when ev.screen = 'entry' and e.id is not null then
      jsonb_build_object('id', e.id, 'number', e.position, 'phase', e.phase, 'track', track(e)) end,
    'next', (select track(x) from entries x where x.queue = ev.current_queue and x.phase = 'pending'
      and (ev.screen <> 'entry' or x.position > coalesce(e.position, 0)) order by x.position limit 1));
end $$;
revoke all on function public.dj_state(text, boolean) from public;
grant execute on function public.dj_state(text, boolean) to anon, authenticated;
notify pgrst, 'reload schema';
