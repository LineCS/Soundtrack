-- Offentligt API. Hver funktion kontrollerer selv adgang via et hemmeligt token.

---------------------------------------------------------------- gæst

create function public.guest_event(p_code text) returns jsonb language sql security definer stable
set search_path = quiz, extensions, pg_temp as $$
  select jsonb_build_object('name', name, 'headline', coalesce(nullif(headline, ''), name), 'subtitle', subtitle, 'welcome', welcome,
    'recommended_answers', recommended_answers, 'date', event_date, 'code', code,
    'status', status, 'submissions_open', submissions_open)
  from events where code = upper(trim(p_code))
$$;

-- Klienten vælger selv sit token, så et gentaget kald giver samme deltager.
create function public.guest_join(p_code text, p_name text, p_token text) returns jsonb language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
declare ev events; p participants; n text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'); k text;
begin
  if length(coalesce(p_token, '')) < 32 then raise exception 'BAD_TOKEN'; end if;
  select * into ev from events where code = upper(trim(p_code)) for update;
  if ev.id is null then raise exception 'NO_EVENT'; end if;
  select * into p from participants where token_hash = hash(p_token);
  if p.id is not null then
    if p.event_id <> ev.id then raise exception 'BAD_TOKEN'; end if;
    return jsonb_build_object('id', p.id);
  end if;
  if ev.status = 'finished' then raise exception 'FINISHED'; end if;
  if length(n) < 1 or length(n) > 40 then raise exception 'BAD_NAME'; end if;
  k := lower(n);
  if exists (select 1 from participants where event_id = ev.id and name_key = k) then raise exception 'NAME_TAKEN'; end if;
  if (select count(*) from participants where event_id = ev.id) >= 60 then raise exception 'FULL'; end if;
  insert into participants (event_id, name, name_key, token_hash) values (ev.id, n, k, hash(p_token)) returning * into p;
  perform notify(ev.id, 'guests');
  return jsonb_build_object('id', p.id);
end $$;

create function public.guest_rename(p_token text, p_name text) returns void language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
declare p participants := require_guest(p_token); n text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  if length(n) < 1 or length(n) > 40 then raise exception 'BAD_NAME'; end if;
  if (select status from events where id = p.event_id) <> 'open' then raise exception 'CLOSED'; end if;
  begin
    update participants set name = n, name_key = lower(n) where id = p.id;
  exception when unique_violation then raise exception 'NAME_TAKEN'; end;
  perform notify(p.event_id, 'guests');
end $$;

create function public.guest_state(p_token text) returns jsonb language plpgsql security definer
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
    res := res || jsonb_build_object('entry', entry_public(e.id) - 'guessed' - 'expected',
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

create function quiz.clean_vals(v jsonb) returns jsonb language plpgsql immutable
set search_path = quiz, extensions, pg_temp as $$
declare r jsonb := '{}'; k text; t text;
begin
  foreach k in array array['artist','title','album'] loop
    t := left(trim(coalesce(v ->> k, '')), 200); if t <> '' then r := r || jsonb_build_object(k, t); end if;
  end loop;
  t := left(trim(coalesce(v ->> 'anecdote', '')), 600); if t <> '' then r := r || jsonb_build_object('anecdote', t); end if;
  t := left(trim(coalesce(v ->> 'extra', '')), 120); if t <> '' then r := r || jsonb_build_object('extra', t); end if;
  t := trim(coalesce(v ->> 'year', ''));
  if t ~ '^(1[5-9]|20)\d\d$' then r := r || jsonb_build_object('year', t::int); end if;
  t := trim(coalesce(v ->> 'own_year', ''));
  if t ~ '^(19|20)\d\d$' then r := r || jsonb_build_object('own_year', t::int); end if;
  t := trim(coalesce(v ->> 'cover', ''));
  if t ~ '^https://coverartarchive\.org/[A-Za-z0-9/_.-]+$' then r := r || jsonb_build_object('cover', t); end if;
  t := left(trim(coalesce(v ->> 'link', '')), 300);
  if t ~ '^https://(open\.spotify\.com|spotify\.link)/[A-Za-z0-9/_?=&%.-]+$' then r := r || jsonb_build_object('link', t); end if;
  t := trim(coalesce(v ->> 'mbid', '')); if t ~ '^[0-9a-f-]{36}$' then r := r || jsonb_build_object('mbid', t); end if;
  if v ->> 'duration_ms' ~ '^\d{1,8}$' then r := r || jsonb_build_object('duration_ms', (v ->> 'duration_ms')::int); end if;
  if jsonb_typeof(v -> 'artists') = 'array' then
    r := r || jsonb_build_object('artists', (select coalesce(jsonb_agg(left(x, 200)), '[]')
      from (select x from jsonb_array_elements_text(v -> 'artists') x limit 10) s));
  end if;
  return r;
end $$;

create function public.guest_save_answer(p_token text, p_question uuid, p_vals jsonb) returns jsonb language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
declare p participants := require_guest(p_token); ev events; q questions; v jsonb;
begin
  select * into ev from events where id = p.event_id for share;
  select * into q from questions where id = p_question and event_id = p.event_id and active and deleted_at is null;
  if q.id is null then raise exception 'NO_QUESTION'; end if;
  if not ev.submissions_open or ev.status = 'finished' then raise exception 'CLOSED'; end if;
  if exists (select 1 from entries e join answers a on a.id = e.answer_id
     where a.question_id = q.id and a.participant_id = p.id and e.phase not in ('pending','skipped')) then raise exception 'LOCKED'; end if;
  v := clean_vals(coalesce(p_vals, '{}'));
  -- Fjernes en besvarelse, eller bliver den ufuldstændig, ryger den ud af puljen igen.
  if not eligible(q.config, v) then
    delete from entries e using answers a where a.id = e.answer_id and a.question_id = q.id and a.participant_id = p.id;
  end if;
  if v = '{}' then
    delete from answers where question_id = q.id and participant_id = p.id;
    return jsonb_build_object('missing', missing_fields(q.config, v), 'ready', false);
  end if;
  insert into answers (event_id, question_id, participant_id, vals) values (p.event_id, q.id, p.id, v)
  on conflict (question_id, participant_id) do update set vals = excluded.vals, updated_at = now();
  return jsonb_build_object('missing', missing_fields(q.config, v), 'ready', eligible(q.config, v));
end $$;

create function public.guest_submit(p_token text) returns void language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
declare p participants := require_guest(p_token); ev events; ready int; need int;
begin
  select * into ev from events where id = p.event_id;
  if not ev.submissions_open then raise exception 'CLOSED'; end if;
  select count(*) into ready from answers a join questions q on q.id = a.question_id
    where a.participant_id = p.id and q.active and q.deleted_at is null and eligible(q.config, a.vals);
  select greatest(1, case when ev.min_required then least(ev.min_answers, count(*)) else 1 end) into need
    from questions where event_id = ev.id and active and deleted_at is null;
  if ready < need then raise exception 'TOO_FEW'; end if;
  update participants set submitted_at = coalesce(submitted_at, now()) where id = p.id;
  perform notify(p.event_id, 'guests');
end $$;

-- Samme kald for alle. For ejeren er værdierne forudsigelser i stedet for gæt.
create function public.guest_save_guess(p_token text, p_entry uuid, p_part text, p_vals jsonb, p_confirm boolean) returns void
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
    continue when (k = 'person') <> (p_part = 'person');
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
    vals = (guesses.vals - (case when p_part = 'person' then array['person'] else array_remove(e.cats, 'person') end)) || excluded.vals,
    confirmed = case when p_confirm and not p_part = any (guesses.confirmed) then guesses.confirmed || p_part else guesses.confirmed end, updated_at = now();
  if p_confirm and not coalesce(was, false) then perform notify(ev.id, 'guess'); end if;
end $$;

---------------------------------------------------------------- præsentation og DJ

create function public.display_state(p_token text) returns jsonb language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
declare ev events; res jsonb;
begin
  select * into ev from events where display_token = p_token;
  if ev.id is null then raise exception 'NO_EVENT'; end if;
  if ev.display_seen_at is null or ev.display_seen_at < now() - interval '10 seconds' then
    update events set display_seen_at = now() where id = ev.id; end if;
  res := jsonb_build_object('event', event_public(ev),
    'guests', (select jsonb_build_object('joined', count(*), 'submitted', count(submitted_at),
        'names', coalesce(jsonb_agg(name order by created_at), '[]')) from participants where event_id = ev.id and active));
  if ev.current_queue is not null then res := res || jsonb_build_object('queue', queue_public(ev.id, ev.current_queue)); end if;
  res := res || jsonb_build_object('pool', queue_public(ev.id, ev.id));
  if ev.screen = 'entry' and ev.current_entry is not null then
    res := res || jsonb_build_object('entry', entry_public(ev.current_entry)); 
    if (select phase from entries where id = ev.current_entry) = 'done' then
      res := res || jsonb_build_object('hits', (select coalesce(jsonb_agg(p.name order by p.name), '[]')
        from points_table(ev.id) t join participants p on p.id = t.participant_id
        where t.entry_id = ev.current_entry and t.role = 'guest' and t.category = 'person' and t.points > 0));
      if ev.compare then res := res || jsonb_build_object('review', owner_review(ev.current_entry)); end if;
    end if;
  end if;
  if board_visible(ev) then res := res || jsonb_build_object('standings', standings(ev.id)); end if;
  if ev.screen = 'session' then res := res || jsonb_build_object('session', session_public(ev)); end if;
  if ev.screen = 'finale' then res := res || jsonb_build_object('finale', finale_public(ev)); end if;
  return res;
end $$;

create function quiz.set_music(p_event uuid, p_action text) returns void language plpgsql
set search_path = quiz, extensions, pg_temp as $$
begin
  if p_action = 'play' then
    update events set music_status = 'playing', music_started_at = now(), music_elapsed_ms = 0 where id = p_event;
  elsif p_action = 'resume' then
    update events set music_status = 'playing', music_started_at = now() where id = p_event and music_status <> 'playing';
  elsif p_action = 'pause' then
    update events set music_status = 'paused',
      music_elapsed_ms = music_elapsed_ms + (extract(epoch from now() - music_started_at) * 1000)::int
    where id = p_event and music_status = 'playing';
  else raise exception 'BAD_ACTION'; end if;
  perform notify(p_event, 'flow');
end $$;

create function quiz.track(e quiz.entries) returns jsonb language sql stable
set search_path = quiz, extensions, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('artist', v -> 'artist', 'title', v -> 'title', 'album', v -> 'album',
    'year', v -> 'year', 'link', v -> 'link', 'duration_ms', v -> 'duration_ms'))
  from (select coalesce(e.facit, (select vals from answers where id = e.answer_id)) v) x
$$;

-- DJ'en ser nummeret, men aldrig hvem der har valgt det, før det er afsløret for alle.
create function public.dj_state(p_token text) returns jsonb language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
declare ev events; e entries;
begin
  select * into ev from events where dj_token = p_token;
  if ev.id is null then raise exception 'NO_EVENT'; end if;
  if ev.dj_seen_at is null or ev.dj_seen_at < now() - interval '10 seconds' then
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

create function public.dj_music(p_token text, p_action text) returns void language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
declare e uuid;
begin
  select id into e from events where dj_token = p_token;
  if e is null then raise exception 'NO_EVENT'; end if;
  perform set_music(e, p_action);
end $$;

---------------------------------------------------------------- administrator: login

create function public.admin_status() returns jsonb language sql security definer stable
set search_path = quiz, extensions, pg_temp as
$$ select jsonb_build_object('needs_setup', password_hash is null or setup_code_hash is not null) from admin_account $$;

create function quiz.new_session() returns text language plpgsql set search_path = quiz, extensions, pg_temp as $$
declare t text := random_token();
begin
  delete from admin_sessions where expires_at < now();
  insert into admin_sessions (token_hash) values (hash(t));
  return t;
end $$;

create function public.admin_setup(p_code text, p_password text) returns jsonb language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
declare a admin_account;
begin
  select * into a from admin_account for update;
  if a.setup_code_hash is null or a.setup_code_hash <> hash(trim(coalesce(p_code, ''))) then return '{"ok":false,"error":"BAD_CODE"}'; end if;
  if length(coalesce(p_password, '')) < 10 or length(p_password) > 72 then return '{"ok":false,"error":"WEAK_PASSWORD"}'; end if;
  update admin_account set password_hash = crypt(p_password, gen_salt('bf', 10)), setup_code_hash = null, updated_at = now() where id;
  delete from admin_sessions where true;
  return jsonb_build_object('ok', true, 'session', new_session());
end $$;

create function public.admin_login(p_password text) returns jsonb language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
declare h text;
begin
  -- Fejl returneres som data, så registreringen af forsøget ikke rulles tilbage.
  select password_hash into h from admin_account for update;
  delete from login_failures where at < now() - interval '1 day';
  if (select count(*) from login_failures where at > now() - interval '10 minutes') >= 10 then
    return '{"ok":false,"error":"TOO_MANY"}'; end if;
  if h is null or crypt(left(coalesce(p_password, ''), 72), h) <> h then
    insert into login_failures default values;
    return '{"ok":false,"error":"BAD_PASSWORD"}';
  end if;
  return jsonb_build_object('ok', true, 'session', new_session());
end $$;

create function public.admin_logout(p_session text) returns void language sql security definer
set search_path = quiz, extensions, pg_temp as $$ delete from admin_sessions where token_hash = hash(p_session) $$;

---------------------------------------------------------------- administrator: arrangementer

create function public.admin_events(p_session text) returns jsonb language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
begin
  perform require_admin(p_session);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'code', e.code, 'name', e.name, 'subtitle', e.subtitle,
      'date', e.event_date, 'is_demo', e.is_demo, 'status', e.status, 'expected_guests', e.expected_guests,
      'guests', (select count(*) from participants p where p.event_id = e.id)) order by e.is_demo, e.created_at desc), '[]') from events e);
end $$;

create function public.admin_create_event(p_session text, p_name text, p_subtitle text, p_date date, p_guests int)
returns uuid language plpgsql security definer set search_path = quiz, extensions, pg_temp as $$
begin
  perform require_admin(p_session);
  if trim(coalesce(p_name, '')) = '' then raise exception 'BAD_NAME'; end if;
  return new_event(p_name, p_subtitle, p_date, p_guests, false);
end $$;

create function public.admin_update_event(p_session text, p_event uuid, p_patch jsonb) returns void language plpgsql security definer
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
    min_answers = case when p_patch ? 'min_answers' then least(greatest((p_patch ->> 'min_answers')::int, 0), 30) else min_answers end,
    min_required = case when p_patch ? 'min_required' then (p_patch ->> 'min_required')::boolean else min_required end,
    recommended_answers = case when p_patch ? 'recommended_answers' then least(greatest((p_patch ->> 'recommended_answers')::int, 0), 30) else recommended_answers end,
    music_seconds = case when p_patch ? 'music_seconds' then nullif(p_patch ->> 'music_seconds', '')::int else music_seconds end
  where id = p_event;
  perform notify(p_event, 'flow');
end $$;

create function quiz.clear_quiz(p_event uuid) returns void language plpgsql
set search_path = quiz, extensions, pg_temp as $$
begin
  update events set status = 'open', paused = false, screen = 'lobby', return_screen = null, current_queue = null,
    current_entry = null, finale_step = 0, compare = false, session_no = 1, session_closed = false, flow_version = flow_version + 1, music_status = 'idle', music_started_at = null,
    music_elapsed_ms = 0 where id = p_event;
  delete from entries where event_id = p_event;
end $$;

-- p_scope: 'quiz' beholder gæster og besvarelser, 'all' fjerner også dem.
create function public.admin_reset_event(p_session text, p_event uuid, p_scope text, p_confirm text) returns void
language plpgsql security definer set search_path = quiz, extensions, pg_temp as $$
declare ev events;
begin
  perform require_admin(p_session);
  select * into ev from events where id = p_event for update;
  if ev.id is null then raise exception 'NO_EVENT'; end if;
  if not ev.is_demo and lower(trim(coalesce(p_confirm, ''))) <> lower(ev.name) then raise exception 'CONFIRM'; end if;
  perform clear_quiz(p_event);
  if p_scope = 'all' then
    delete from participants where event_id = p_event;
    update events set submissions_open = true where id = p_event;
    if ev.is_demo then perform fill_demo(p_event); end if;
  end if;
  perform notify(p_event, 'flow');
end $$;

create function public.admin_delete_event(p_session text, p_event uuid, p_confirm text) returns void
language plpgsql security definer set search_path = quiz, extensions, pg_temp as $$
declare ev events;
begin
  perform require_admin(p_session);
  select * into ev from events where id = p_event for update;
  if ev.id is null then return; end if;
  if lower(trim(coalesce(p_confirm, ''))) <> lower(ev.name) then raise exception 'CONFIRM'; end if;
  delete from events where id = p_event;
end $$;

---------------------------------------------------------------- administrator: spørgsmål og gæster

create function public.admin_save_question(p_session text, p_event uuid, p_id uuid, p_data jsonb) returns uuid
language plpgsql security definer set search_path = quiz, extensions, pg_temp as $$
declare q uuid; x uuid;
begin
  perform require_admin(p_session);
  perform 1 from events where id = p_event for update;
  if trim(coalesce(p_data ->> 'title', '')) = '' then raise exception 'BAD_TITLE'; end if;
  if p_id is null then
    insert into questions (event_id, position, title, prompt, help, active, config)
    values (p_event, (select coalesce(max(position), 0) + 1 from questions where event_id = p_event),
      left(trim(p_data ->> 'title'), 160), left(coalesce(p_data ->> 'prompt', ''), 400), left(coalesce(p_data ->> 'help', ''), 400),
      coalesce((p_data ->> 'active')::boolean, true), clean_config(p_data -> 'config')) returning id into q;
  else
    update questions set title = left(trim(p_data ->> 'title'), 160), prompt = left(coalesce(p_data ->> 'prompt', ''), 400),
      help = left(coalesce(p_data ->> 'help', ''), 400), active = coalesce((p_data ->> 'active')::boolean, active),
      config = clean_config(p_data -> 'config')
    where id = p_id and event_id = p_event and deleted_at is null returning id into q;
    if q is null then raise exception 'NO_QUESTION'; end if;
    -- Ændrede pointregler slår også igennem på allerede spillede besvarelser.
    for x in select id from entries where question_id = q and phase in ('locked','revealing','done') loop perform score_entry(x); end loop;
    if not coalesce((p_data ->> 'active')::boolean, true) then delete from entries where question_id = q and phase = 'pending'; end if;
  end if;
  perform notify(p_event, 'flow');
  return q;
end $$;

create function public.admin_order_questions(p_session text, p_event uuid, p_ids uuid[]) returns void
language plpgsql security definer set search_path = quiz, extensions, pg_temp as $$
begin
  perform require_admin(p_session);
  update questions q set position = i.n from unnest(p_ids) with ordinality i(id, n) where q.id = i.id and q.event_id = p_event;
  perform notify(p_event, 'flow');
end $$;

create function public.admin_delete_question(p_session text, p_event uuid, p_id uuid) returns void
language plpgsql security definer set search_path = quiz, extensions, pg_temp as $$
begin
  perform require_admin(p_session);
  if exists (select 1 from entries where question_id = p_id and phase not in ('pending','skipped')) then raise exception 'ROUND_PLAYED'; end if;
  delete from entries where question_id = p_id and event_id = p_event;
  -- Blød sletning: indsamlede svar bliver liggende og kan gendannes.
  update questions set deleted_at = now() where id = p_id and event_id = p_event;
  perform notify(p_event, 'flow');
end $$;

create function public.admin_restore_question(p_session text, p_event uuid, p_id uuid) returns void
language plpgsql security definer set search_path = quiz, extensions, pg_temp as $$
begin
  perform require_admin(p_session);
  update questions set deleted_at = null where id = p_id and event_id = p_event;
  perform notify(p_event, 'flow');
end $$;

create function public.admin_guest_active(p_session text, p_guest uuid, p_active boolean) returns void
language plpgsql security definer set search_path = quiz, extensions, pg_temp as $$
declare e uuid;
begin
  perform require_admin(p_session);
  update participants set active = p_active where id = p_guest returning event_id into e;
  perform notify(e, 'guests');
end $$;

create function public.admin_delete_guest(p_session text, p_guest uuid) returns void
language plpgsql security definer set search_path = quiz, extensions, pg_temp as $$
declare p participants; ev events;
begin
  perform require_admin(p_session);
  select * into p from participants where id = p_guest;
  if p.id is null then return; end if;
  select * into ev from events where id = p.event_id for update;
  if exists (select 1 from entries where id = ev.current_entry and owner_id = p.id) then
    update events set screen = 'round_intro', current_entry = null, flow_version = flow_version + 1 where id = ev.id;
  end if;
  delete from participants where id = p.id;
  perform notify(ev.id, 'flow');
end $$;

-- Ny adgang til en gæst, der har mistet sin session. Det gamle link holder op med at virke.
create function public.admin_guest_link(p_session text, p_guest uuid) returns text
language plpgsql security definer set search_path = quiz, extensions, pg_temp as $$
declare t text := random_token();
begin
  perform require_admin(p_session);
  update participants set token_hash = hash(t) where id = p_guest;
  if not found then raise exception 'UNKNOWN_GUEST'; end if;
  return t;
end $$;

---------------------------------------------------------------- administrator: live

create function public.admin_state(p_session text, p_event uuid) returns jsonb language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
declare ev events; e entries; res jsonb;
begin
  perform require_admin(p_session);
  select * into ev from events where id = p_event;
  if ev.id is null then raise exception 'NO_EVENT'; end if;
  select * into e from entries where id = ev.current_entry;
  res := jsonb_build_object(
    'event', event_public(ev) || jsonb_build_object('expected_guests', ev.expected_guests, 'welcome', ev.welcome, 'display_token', ev.display_token,
      'dj_token', ev.dj_token, 'music_seconds', ev.music_seconds,
      'display_online', coalesce(ev.display_seen_at > now() - interval '30 seconds', false),
      'dj_online', coalesce(ev.dj_seen_at > now() - interval '30 seconds', false)),
    'guests', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'submitted', p.submitted_at is not null,
        'active', p.active, 'is_fake', p.is_fake, 'online', p.is_fake or p.last_seen > now() - interval '45 seconds',
        'answers', (select count(*) from questions q join answers a on a.question_id = q.id and a.participant_id = p.id
           where q.active and q.deleted_at is null and eligible(q.config, a.vals)))
        order by p.name), '[]') from participants p where p.event_id = ev.id),
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'position', q.position, 'title', q.title, 'prompt', q.prompt,
        'help', q.help, 'active', q.active, 'config', q.config, 'deleted', q.deleted_at is not null,
        'answers', (select count(*) from answers a where a.question_id = q.id and eligible(q.config, a.vals)),
        'entries', (select count(*) from entries x where x.question_id = q.id and x.phase <> 'pending'),
        'played', (select count(*) from entries x where x.question_id = q.id and x.phase = 'done')) order by q.position), '[]')
      from questions q where q.event_id = ev.id),
    'standings', standings(ev.id), 'session', session_public(ev));
  res := res || jsonb_build_object('pool', queue_public(ev.id, ev.id));
  if ev.current_queue is not null then
    res := res || jsonb_build_object('queue', queue_public(ev.id, ev.current_queue),
      'items', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'number', position, 'phase', phase) order by position), '[]')
        from entries where queue = ev.current_queue));
  end if;
  if ev.screen = 'entry' and e.id is not null then
    res := res || jsonb_build_object('entry', entry_public(e.id),
      'waiting', (select coalesce(jsonb_agg(p.name order by p.name), '[]') from participants p where p.event_id = ev.id and p.active
        and not exists (select 1 from guesses g where g.entry_id = e.id and g.participant_id = p.id and e.parts[e.part] = any (g.confirmed))));
    -- Gæt og ejer sendes først til kontrolpanelet, når alt er afsløret.
    if e.phase = 'done' then
      res := res || jsonb_build_object('owner_review', owner_review(e.id), 'review', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name,
          'own', p.id = e.owner_id, 'vals', case when p.id = e.owner_id then '{}' else coalesce(g.vals, '{}') end || case when p.id <> e.owner_id and g.vals ? 'person' then
             jsonb_build_object('person', (select name from participants where id::text = g.vals ->> 'person')) else '{}' end,
          'points', (select coalesce(jsonb_object_agg(t.category, t.points), '{}') from points_table(ev.id) t
             where t.entry_id = e.id and t.participant_id = p.id)) order by p.name), '[]')
        from participants p left join guesses g on g.participant_id = p.id and g.entry_id = e.id
        where p.event_id = ev.id and (p.active or g.entry_id is not null)));
    end if;
  end if;
  if ev.screen = 'finale' then res := res || jsonb_build_object('finale', finale_public(ev)); end if;
  return res;
end $$;

-- Alle trin i quizzen. p_version er den version, quizmasteren så, da knappen blev trykket.
-- Er den forældet (dobbeltklik, to faner), sker der ingenting.
create function public.admin_flow(p_session text, p_event uuid, p_action text, p_version bigint, p_arg uuid default null)
returns jsonb language plpgsql security definer set search_path = quiz, extensions, pg_temp as $$
declare ev events; e entries; n uuid; ms int;
begin
  perform require_admin(p_session);
  select * into ev from events where id = p_event for update;
  if ev.id is null then raise exception 'NO_EVENT'; end if;
  if ev.flow_version <> p_version then return jsonb_build_object('stale', true, 'version', ev.flow_version); end if;
  select * into e from entries where id = ev.current_entry for update;

  -- Finalen og pauseskærmen kan altid nås, også midt i en besvarelse. Den tæller så ikke med,
  -- men kan genoptages.
  if ev.paused and p_action in ('finale', 'lobby', 'show_scoreboard', 'end_session') then
    update events set paused = false where id = ev.id;
    if e.remaining_ms is not null then
      update entries set deadline = now() + make_interval(secs => remaining_ms / 1000.0), remaining_ms = null where id = e.id;
    end if;
  elsif ev.paused and p_action <> 'resume' then raise exception 'PAUSED'; end if;

  if p_action in ('start_pool', 'start_round') then
    if p_action = 'start_pool' then p_arg := ev.id;
    elsif not exists (select 1 from questions where id = p_arg and event_id = ev.id and deleted_at is null) then raise exception 'NO_QUESTION'; end if;
    perform sync_queue(ev.id, p_arg);
    if not exists (select 1 from entries where queue = p_arg) then raise exception 'NO_ANSWERS'; end if;
    update events set status = 'live', screen = 'round_intro', current_queue = p_arg, current_entry = null, return_screen = null,
      music_status = 'idle' where id = ev.id;

  elsif p_action in ('next', 'skip') then
    if ev.current_queue is null then raise exception 'BAD_ACTION'; end if;
    if p_action = 'next' and ev.screen = 'entry' and e.phase in ('guessing','locked','revealing') then raise exception 'BAD_ACTION'; end if;
    if p_action = 'skip' then
      if ev.screen <> 'entry' or e.phase not in ('guessing', 'locked') then raise exception 'BAD_ACTION'; end if;
      delete from guesses where entry_id = e.id; delete from scores where entry_id = e.id;
      update entries set phase = 'skipped', step = 0, facit = null, deadline = null, remaining_ms = null where id = e.id;
    end if;
    perform sync_queue(ev.id, ev.current_queue);
    select id into n from entries where queue = ev.current_queue and phase not in ('done', 'skipped')
      order by (position > coalesce(e.position, 0)) desc, position limit 1;
    if n is not null then perform open_entry(n);
    else
      update events set screen = 'round_done', current_entry = null, music_status = 'idle' where id = ev.id;
    end if;

  elsif p_action = 'prev' then
    select id into n from entries where queue = ev.current_queue and position < coalesce(e.position, 1000000) order by position desc limit 1;
    if n is null then raise exception 'BAD_ACTION'; end if;
    perform open_entry(n);

  elsif p_action = 'goto' then
    if not exists (select 1 from entries where id = p_arg and event_id = ev.id) then raise exception 'BAD_ACTION'; end if;
    perform open_entry(p_arg);

  -- Lukker for personen og åbner for musikken. Alle telefoner skifter samtidig og får samme nedtælling.
  elsif p_action = 'next_part' then
    if ev.screen <> 'entry' or e.phase <> 'guessing' or e.part >= cardinality(e.parts) then raise exception 'BAD_ACTION'; end if;
    if ev.is_demo then perform demo_guesses(e.id, 0.93); end if;
    update entries set part = part + 1, remaining_ms = null, deadline = (select now() + make_interval(secs => nullif(config ->> 'time_limit', '')::int)
      from questions where id = e.question_id) where id = e.id;

  elsif p_action = 'compare' then
    if ev.screen <> 'entry' or e.phase <> 'done' then raise exception 'BAD_ACTION'; end if;
    update events set compare = not compare where id = ev.id;

  elsif p_action = 'end_session' then
    if ev.session_closed or not exists (select 1 from entries where event_id = ev.id and session_no = ev.session_no and phase = 'done') then raise exception 'BAD_ACTION'; end if;
    update events set screen = 'session', session_closed = true, return_screen = null, current_entry = null, music_status = 'idle' where id = ev.id;

  elsif p_action = 'lock' then
    if ev.screen <> 'entry' or e.phase <> 'guessing' then raise exception 'BAD_ACTION'; end if;
    if ev.is_demo then perform demo_guesses(e.id, 0.93); end if;
    if e.part < cardinality(e.parts) then raise exception 'BAD_ACTION'; end if;
    update entries set phase = 'locked', deadline = null, remaining_ms = null where id = e.id;
    perform score_entry(e.id);

  elsif p_action = 'reopen' then
    if ev.screen <> 'entry' or e.phase <> 'locked' then raise exception 'BAD_ACTION'; end if;
    update entries set phase = 'guessing', deadline = null where id = e.id;
    delete from scores where entry_id = e.id;

  elsif p_action = 'reveal' then
    if ev.screen <> 'entry' or e.phase not in ('locked', 'revealing') then raise exception 'BAD_ACTION'; end if;
    update entries set step = step + 1,
      phase = case when step + 1 >= cardinality(steps) then 'done' else 'revealing' end where id = e.id;

  elsif p_action = 'pause' then
    if e.phase = 'guessing' and e.deadline is not null then
      update entries set remaining_ms = greatest(0, extract(epoch from deadline - now()) * 1000)::int, deadline = null where id = e.id;
    end if;
    update events set paused = true where id = ev.id;
    if ev.music_status = 'playing' then perform set_music(ev.id, 'pause'); end if;

  elsif p_action = 'resume' then
    if not ev.paused then raise exception 'BAD_ACTION'; end if;
    if e.remaining_ms is not null then
      update entries set deadline = now() + make_interval(secs => remaining_ms / 1000.0), remaining_ms = null where id = e.id;
    end if;
    update events set paused = false where id = ev.id;

  elsif p_action = 'show_scoreboard' then
    update events set return_screen = case when screen in ('scoreboard','finale') then coalesce(return_screen, 'lobby') else screen end,
      screen = 'scoreboard' where id = ev.id;

  elsif p_action = 'hide_scoreboard' then
    if ev.screen not in ('scoreboard', 'finale') then raise exception 'BAD_ACTION'; end if;
    update events set status = 'live', screen = case when return_screen = 'entry' and current_entry is null then 'lobby' else coalesce(return_screen, 'lobby') end,
      return_screen = null where id = ev.id;

  elsif p_action = 'lobby' then
    update events set screen = 'lobby', return_screen = null, current_entry = null, music_status = 'idle' where id = ev.id;

  elsif p_action = 'finale' then
    update events set return_screen = case when screen in ('scoreboard','finale') then coalesce(return_screen, 'lobby') else screen end,
      screen = 'finale', finale_step = 0 where id = ev.id;

  elsif p_action = 'finale_next' then
    if ev.screen <> 'finale' or ev.finale_step >= 4 then raise exception 'BAD_ACTION'; end if;
    update events set finale_step = finale_step + 1, status = case when finale_step + 1 >= 4 then 'finished' else status end where id = ev.id;

  elsif p_action = 'finale_prev' then
    if ev.screen <> 'finale' or ev.finale_step <= 0 then raise exception 'BAD_ACTION'; end if;
    update events set finale_step = finale_step - 1, status = 'live' where id = ev.id;

  else raise exception 'BAD_ACTION';
  end if;

  update events set flow_version = flow_version + 1 where id = ev.id;
  perform notify(ev.id, 'flow');
  return jsonb_build_object('stale', false, 'version', ev.flow_version + 1);
end $$;

create function public.admin_music(p_session text, p_event uuid, p_action text) returns void language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
begin perform require_admin(p_session); perform set_music(p_event, p_action); end $$;

-- Bevidst smugkig. Klienten kræver en ekstra bekræftelse, før den kaldes.
create function public.admin_peek(p_session text, p_event uuid) returns jsonb language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
begin
  perform require_admin(p_session);
  return (select jsonb_build_object('track', track(e), 'anecdote', e.facit -> 'anecdote', 'owner', p.name)
    from events ev join entries e on e.id = ev.current_entry join participants p on p.id = e.owner_id where ev.id = p_event);
end $$;

create function public.admin_accept(p_session text, p_entry uuid, p_category text, p_text text, p_on boolean) returns void
language plpgsql security definer set search_path = quiz, extensions, pg_temp as $$
declare e entries; l jsonb;
begin
  perform require_admin(p_session);
  select * into e from entries where id = p_entry for update;
  if e.phase is distinct from 'done' or p_category not in ('artist','title','album','year','extra') or trim(coalesce(p_text, '')) = '' then raise exception 'BAD_ACTION'; end if;
  select coalesce(jsonb_agg(x), '[]') into l from jsonb_array_elements_text(coalesce(e.accepted -> p_category, '[]')) x where squash(x) <> squash(p_text);
  if p_on then l := l || to_jsonb(left(trim(p_text), 120)); end if;
  update entries set accepted = accepted || jsonb_build_object(p_category, l) where id = p_entry;
  perform score_entry(p_entry);
  perform notify(e.event_id, 'flow');
end $$;

create function public.admin_set_points(p_session text, p_entry uuid, p_guest uuid, p_category text, p_points int) returns void
language plpgsql security definer set search_path = quiz, extensions, pg_temp as $$
declare e entries; mx int;
begin
  perform require_admin(p_session);
  select * into e from entries where id = p_entry for update;
  if e.phase is distinct from 'done' or not p_category = any (e.cats) or p_guest = e.owner_id
     or not exists (select 1 from participants where id = p_guest and event_id = e.event_id) then raise exception 'BAD_ACTION'; end if;
  if p_points is null then delete from score_overrides where entry_id = p_entry and participant_id = p_guest and category = p_category;
  else
    select (config #>> array['points', p_category])::int into mx from questions where id = e.question_id;
    insert into score_overrides values (p_entry, p_guest, p_category, least(greatest(p_points, 0), mx))
    on conflict (entry_id, participant_id, category) do update set points = excluded.points;
  end if;
  perform score_entry(p_entry); -- ejerens forudsigelser måles mod det rettede resultat
  perform notify(e.event_id, 'flow');
end $$;

create function public.admin_export(p_session text, p_event uuid) returns jsonb language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
begin
  perform require_admin(p_session);
  return jsonb_build_object(
    'event', (select jsonb_build_object('name', name, 'subtitle', subtitle, 'date', event_date, 'ranking', ranking) from events where id = p_event),
    'standings', standings(p_event),
    'rounds', (select coalesce(jsonb_agg(jsonb_build_object('title', title, 'standings', standings(p_event, id)) order by position), '[]')
      from questions q where event_id = p_event and exists (select 1 from entries e where e.question_id = q.id and e.phase = 'done')),
    'sessions', (select coalesce(jsonb_agg(jsonb_build_object('no', n, 'standings', standings(p_event, null, n)) order by n), '[]')
      from (select distinct session_no n from entries where event_id = p_event and phase = 'done') x),
    'owner_reviews', (select coalesce(jsonb_agg(jsonb_build_object('question', q.title) || owner_review(e.id) order by e.position), '[]')
      from entries e join questions q on q.id = e.question_id where e.event_id = p_event and e.phase = 'done'),
    'answers', (select coalesce(jsonb_agg(jsonb_build_object('question', q.title, 'name', p.name) || a.vals order by q.position, p.name), '[]')
      from answers a join questions q on q.id = a.question_id join participants p on p.id = a.participant_id where a.event_id = p_event));
end $$;

create function public.admin_round_standings(p_session text, p_event uuid) returns jsonb language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
begin
  perform require_admin(p_session);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', 'session-' || n, 'title', 'Session ' || n, 'standings', standings(p_event, null, n)) order by n), '[]')
      from (select distinct session_no n from entries where event_id = p_event and phase = 'done') x)
    || (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'standings', standings(p_event, id)) order by position), '[]')
      from questions q where event_id = p_event and exists (select 1 from entries e where e.question_id = q.id and e.phase = 'done'));
end $$;
