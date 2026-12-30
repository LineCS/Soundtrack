-- Valgfrit: person og musik besvares på én gang, på én skærm og med ét tryk på send.
-- Den svarfase hedder 'all'. Resten af quizzen (låsning, point, afsløring, pause, time_up) er uændret,
-- og standarden er stadig 'split', så et arrangement kun ændres, når quizmasteren vælger det.
-- Samlet har sin egen tid, som standard 120 sekunder (tom = ingen). Gælder fra den næste sang, der åbnes.
alter table quiz.events add column answer_mode text not null default 'split' check (answer_mode in ('split','together')),
  add column together_seconds int default 120 check (together_seconds between 10 and 1800);

create or replace function quiz.open_entry(p_entry uuid) returns void language plpgsql
set search_path = quiz, extensions, pg_temp as $$
declare e entries; ev events; cfg jsonb; f jsonb; c text[]; s text[]; b text[]; pt text[];
begin
  select * into e from entries where id = p_entry for update;
  select * into ev from events where id = e.event_id;
  if e.phase <> 'done' then
    -- Det første nye efter en afsluttet session begynder den næste.
    if ev.session_closed then
      update events set session_no = session_no + 1, session_closed = false where id = ev.id returning * into ev;
    end if;
    update entries set session_no = ev.session_no where id = p_entry;
  end if;
  if e.phase in ('pending', 'skipped') then
    select q.config, a.vals into cfg, f from answers a join questions q on q.id = a.question_id where a.id = e.answer_id;
    select coalesce(array_agg(x order by o), '{}') into c
      from jsonb_array_elements_text(cfg -> 'guess') with ordinality t(x, o) where x = 'person' or has_val(f, x);
    select coalesce(array_agg(x order by o), '{}') into s
      from jsonb_array_elements_text(cfg -> 'reveal') with ordinality t(x, o) where x = 'person' or has_val(f, x);
    select coalesce(array_agg(x order by o), '{}') into b
      from jsonb_array_elements_text(cfg -> 'before') with ordinality t(x, o) where has_val(f, x);
    pt := (case when 'person' = any (c) then array['person'] else '{}' end) || (case when cardinality(array_remove(c, 'person')) > 0 then array['music'] else '{}' end);
    if ev.answer_mode = 'together' and cardinality(pt) = 2 then pt := array['all']; end if;
    update entries set phase = 'guessing', step = 0, part = 1,
      parts = pt,
      facit = f, cats = c, steps = s, before = b, remaining_ms = null,
      deadline = now() + make_interval(secs => case when pt = array['all'] then ev.together_seconds else (cfg ->> 'time_limit')::int end)
    where id = p_entry;
  end if;
  update events set screen = 'entry', current_queue = e.queue, current_entry = p_entry, return_screen = null, compare = false,
    music_status = 'idle', music_started_at = null, music_elapsed_ms = 0 where id = e.event_id;
end $$;

create or replace function quiz.event_public(ev quiz.events) returns jsonb language sql stable
set search_path = quiz, extensions, pg_temp as $$
  select jsonb_build_object('id', ev.id, 'code', ev.code, 'name', ev.name,
    'headline', coalesce(nullif(ev.headline, ''), ev.name), 'subtitle', ev.subtitle, 'date', ev.event_date,
    'is_demo', ev.is_demo, 'status', ev.status, 'paused', ev.paused, 'submissions_open', ev.submissions_open,
    'screen', ev.screen, 'finale_step', ev.finale_step, 'version', ev.flow_version, 'ranking', ev.ranking,
    'compare', ev.compare, 'session_no', ev.session_no, 'mode', ev.mode, 'answer_mode', ev.answer_mode, 'together_seconds', ev.together_seconds, 'min_answers', ev.min_answers, 'min_required', ev.min_required,
    'recommended_answers', ev.recommended_answers, 'music_status', ev.music_status, 'now', clock_timestamp())
$$;

-- Telefonen må gerne vide, hvor mange der har svaret. Ejeren tæller med som alle andre, så tallet røber intet.
create or replace function public.guest_state(p_token text) returns jsonb language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
declare p participants := require_guest(p_token); ev events; e entries; st jsonb; res jsonb;
begin
  if p.last_seen < now() - interval '15 seconds' then update participants set last_seen = now() where id = p.id; end if;
  select * into ev from events where id = p.event_id;
  res := jsonb_build_object('event', event_public(ev),
    'me', jsonb_build_object('id', p.id, 'name', p.name, 'submitted', p.submitted_at is not null),
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'title', q.title, 'prompt', q.prompt, 'help', q.help,
        'fields', q.config -> 'fields', 'music_search', q.config -> 'music_search', 'anecdote_label', q.config -> 'anecdote_label',
        'own_year_label', q.config -> 'own_year_label', 'icon', q.config -> 'icon', 'extra_label', q.config -> 'extra_label',
        'vals', coalesce(a.vals, '{}'), 'missing', missing_fields(q.config, a.vals), 'ready', eligible(q.config, a.vals),
        'locked', not ev.submissions_open or exists (select 1 from entries x where x.answer_id = a.id and x.phase not in ('pending','skipped')))
        order by q.position), '[]')
      from questions q left join answers a on a.question_id = q.id and a.participant_id = p.id
      where q.event_id = ev.id and q.active and q.deleted_at is null));
  if ev.current_queue is not null and ev.screen in ('round_intro','entry','round_done') then
    res := res || jsonb_build_object('queue', queue_public(ev.id, ev.current_queue));
  end if;
  if ev.screen = 'entry' and ev.current_entry is not null then
    select * into e from entries where id = ev.current_entry;
    res := res || jsonb_build_object('entry', entry_public(e.id),
      -- Kun telefonen selv får at vide, om sangen er dens egen. Felterne er de samme for alle.
      'mine', e.owner_id = p.id,
      'people', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]') from participants
        where event_id = ev.id and id <> p.id and (active or id = e.owner_id)),
      'guess', (select jsonb_build_object('vals', vals, 'confirmed', confirmed) from guesses where entry_id = e.id and participant_id = p.id));
    if e.phase in ('revealing', 'done') then
      -- Kun kategorier, der allerede er afsløret. Ejerens point følger samme takt som alle andres.
      res := res || jsonb_build_object('result', jsonb_build_object(
        'points', (select coalesce(jsonb_object_agg(c, coalesce(
            (select points from score_overrides o where o.entry_id = e.id and o.participant_id = p.id and o.category = c),
            (select points from scores s where s.entry_id = e.id and s.participant_id = p.id and s.category = c), 0)), '{}')
          from unnest(e.cats) c where c = any (e.steps[1 : e.step])),
        'review', case when e.phase = 'done' and e.owner_id = p.id then owner_review(e.id) end));
    end if;
  end if;
  if ev.screen = 'session' then res := res || jsonb_build_object('session', session_public(ev)); end if;
  if board_visible(ev) then res := res || jsonb_build_object('standings', standings(ev.id)); end if;
  if ev.screen = 'finale' then res := res || jsonb_build_object('finale', finale_public(ev)); end if;
  return res;
end $$;

create or replace function public.guest_save_guess(p_token text, p_entry uuid, p_part text, p_vals jsonb, p_confirm boolean) returns void
language plpgsql security definer set search_path = quiz, extensions, pg_temp as $$
declare p participants := require_guest(p_token); ev events; e entries; v jsonb := '{}'; k text; was boolean; others int;
begin
  -- "for share" spærrer mod, at quizmasteren lukker for gæt midt i skrivningen.
  select * into ev from events where id = p.event_id for share;
  select * into e from entries where id = p_entry and event_id = p.event_id;
  if e.id is null or ev.current_entry is distinct from e.id or ev.screen <> 'entry' or e.phase <> 'guessing' or ev.paused
     or e.parts[e.part] is distinct from p_part
     or (e.deadline is not null and now() > e.deadline + interval '2 seconds') then raise exception 'GUESS_CLOSED'; end if;
  p_vals := coalesce(p_vals, '{}');
  select count(*) into others from participants where event_id = p.event_id and id <> p.id and active;
  foreach k in array e.cats loop
    continue when p_part <> 'all' and (k = 'person') <> (p_part = 'person');
    if e.owner_id = p.id then
      if k = 'person' then
        -- Den, ejeren ikke har markeret, er et nej.
        v := v || jsonb_build_object('person', (select coalesce(jsonb_object_agg(id, p_vals #> array['person', id::text] is not distinct from 'true'::jsonb), '{}')
          from participants where event_id = p.event_id and id <> p.id and active));
      elsif p_vals ->> k ~ '^\d{1,2}$' and (p_vals ->> k)::int <= others then v := v || jsonb_build_object(k, (p_vals ->> k)::int);
      end if;
    elsif k = 'person' then
      if exists (select 1 from participants where event_id = p.event_id and id <> p.id and id::text = p_vals ->> 'person') then
        v := v || jsonb_build_object('person', p_vals ->> 'person'); end if;
    elsif k = 'year' then
      if p_vals ->> 'year' ~ '^\d{4}$' then v := v || jsonb_build_object('year', (p_vals ->> 'year')::int); end if;
    elsif has_val(p_vals, k) then v := v || jsonb_build_object(k, left(trim(p_vals ->> k), 120));
    end if;
  end loop;
  select p_part = any (confirmed) into was from guesses where entry_id = e.id and participant_id = p.id;
  insert into guesses (entry_id, participant_id, vals, confirmed)
  values (e.id, p.id, v, case when p_confirm then array[p_part] else '{}' end)
  on conflict (entry_id, participant_id) do update set
    -- Kun den åbne svarfase skrives. Den anden er allerede låst.
    vals = (guesses.vals - (case when p_part = 'all' then e.cats when p_part = 'person' then array['person'] else array_remove(e.cats, 'person') end)) || excluded.vals,
    confirmed = case when p_confirm and not p_part = any (guesses.confirmed) then guesses.confirmed || p_part else guesses.confirmed end, updated_at = now();
  if p_confirm and not coalesce(was, false) then perform notify(ev.id, 'guess'); end if;
end $$;

create or replace function quiz.demo_guesses(p_entry uuid, p_share numeric) returns void language plpgsql
set search_path = quiz, extensions, pg_temp as $$
declare e entries; p record; c text; v jsonb; skill numeric; other jsonb; pt text; n int;
begin
  select * into e from entries where id = p_entry;
  if not (select is_demo from events where id = e.event_id) or e.phase <> 'guessing' then return; end if;
  pt := e.parts[e.part];
  select count(*) - 1 into n from participants where event_id = e.event_id and active;
  for p in select x.id, x.name from participants x where x.event_id = e.event_id and x.is_fake and x.active
      and not exists (select 1 from guesses g where g.entry_id = e.id and g.participant_id = x.id and pt = any (g.confirmed)) loop
    continue when random() > p_share;
    v := '{}';
    foreach c in array e.cats loop
      continue when pt <> 'all' and (c = 'person') <> (pt = 'person');
      if p.id = e.owner_id then
        -- Ejeren forudsiger de andre: nogle rigtigt, nogle forkert.
        if c = 'person' then
          v := v || jsonb_build_object('person', (select jsonb_object_agg(id, random() < 0.4) from participants where event_id = e.event_id and id <> p.id and active));
        else v := v || jsonb_build_object(c, least(n, greatest(0, round(n * 0.4 + (random() - 0.5) * 5)))::int); end if;
        continue;
      end if;
      -- Hver fiktiv gæst har sin egen, faste styrke som musikkender og menneskekender.
      skill := 0.2 + (get_byte(digest(p.name || case when c = 'person' then 'P' else 'M' end, 'sha256'), 0) % 60) / 100.0;
      if c = 'person' then
        v := v || jsonb_build_object('person', case when random() < skill then e.owner_id
          else (select id from participants where event_id = e.event_id and id <> p.id order by random() limit 1) end);
      elsif random() < 0.08 then null; -- sprang feltet over
      elsif random() < skill then
        v := v || jsonb_build_object(c, case when c <> 'year' and random() < 0.3 then lower(e.facit ->> c) else e.facit ->> c end);
      elsif c = 'year' then v := v || jsonb_build_object('year', (e.facit ->> 'year')::int + (array[-7,-4,-3,-2,2,3,5,8])[1 + floor(random() * 8)::int]);
      else
        select vals into other from answers where event_id = e.event_id and id <> e.answer_id order by random() limit 1;
        v := v || jsonb_build_object(c, other ->> c);
      end if;
    end loop;
    insert into guesses (entry_id, participant_id, vals, confirmed) values (e.id, p.id, v, array[pt])
    on conflict (entry_id, participant_id) do update set vals = guesses.vals || excluded.vals, confirmed = guesses.confirmed || pt;
  end loop;
end $$;

create or replace function public.admin_update_event(p_session text, p_event uuid, p_patch jsonb) returns void language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
begin
  perform require_admin(p_session);
  if p_patch ? 'name' and trim(coalesce(p_patch ->> 'name', '')) = '' then raise exception 'BAD_NAME'; end if;
  update events set
    name = case when p_patch ? 'name' then left(trim(p_patch ->> 'name'), 120) else name end,
    headline = case when p_patch ? 'headline' then left(trim(coalesce(p_patch ->> 'headline', '')), 120) else headline end,
    welcome = case when p_patch ? 'welcome' then left(coalesce(p_patch ->> 'welcome', ''), 3000) else welcome end,
    subtitle = case when p_patch ? 'subtitle' then left(coalesce(p_patch ->> 'subtitle', ''), 200) else subtitle end,
    event_date = case when p_patch ? 'date' then nullif(p_patch ->> 'date', '')::date else event_date end,
    expected_guests = case when p_patch ? 'expected_guests' then least(greatest((p_patch ->> 'expected_guests')::int, 1), 60) else expected_guests end,
    submissions_open = case when p_patch ? 'submissions_open' then (p_patch ->> 'submissions_open')::boolean else submissions_open end,
    ranking = case when p_patch ? 'ranking' then p_patch ->> 'ranking' else ranking end,
    mode = case when p_patch ? 'mode' then p_patch ->> 'mode' else mode end,
    answer_mode = case when p_patch ? 'answer_mode' then p_patch ->> 'answer_mode' else answer_mode end,
    together_seconds = case when p_patch ? 'together_seconds' then nullif(p_patch ->> 'together_seconds', '')::int else together_seconds end,
    min_answers = case when p_patch ? 'min_answers' then least(greatest((p_patch ->> 'min_answers')::int, 0), 30) else min_answers end,
    min_required = case when p_patch ? 'min_required' then (p_patch ->> 'min_required')::boolean else min_required end,
    recommended_answers = case when p_patch ? 'recommended_answers' then least(greatest((p_patch ->> 'recommended_answers')::int, 0), 30) else recommended_answers end,
    music_seconds = case when p_patch ? 'music_seconds' then nullif(p_patch ->> 'music_seconds', '')::int else music_seconds end
  where id = p_event;
  perform notify(p_event, 'flow');
end $$;

notify pgrst, 'reload schema';
