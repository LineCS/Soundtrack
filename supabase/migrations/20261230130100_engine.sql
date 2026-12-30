-- Quizmotorens interne funktioner. Ingen af dem kan kaldes fra klienter.

create function quiz.hash(t text) returns text language sql immutable
set search_path = quiz, extensions, pg_temp as
$$ select encode(digest(t, 'sha256'), 'hex') $$;

create function quiz.random_code(n int, alphabet text default 'ABCDEFGHJKMNPQRSTUVWXYZ23456789')
returns text language sql volatile set search_path = quiz, extensions, pg_temp as
$$ select string_agg(substr(alphabet, 1 + get_byte(gen_random_bytes(1), 0) % length(alphabet), 1), '')
   from generate_series(1, n) $$;

create function quiz.random_token() returns text language sql volatile
set search_path = quiz, extensions, pg_temp as $$ select encode(gen_random_bytes(24), 'hex') $$;

-- Fortæller klienterne, at noget er ændret. Der sendes aldrig indhold med.
create function quiz.notify(p_event uuid, p_kind text) returns void language plpgsql
set search_path = quiz, extensions, pg_temp as $$
begin
  perform realtime.send(jsonb_build_object('kind', p_kind), 'changed', 'event:' || p_event, false);
exception when others then null; -- realtime må aldrig vælte quizzen; klienterne poller også
end $$;

---------------------------------------------------------------- tekstsammenligning

create function quiz.squash(t text) returns text language sql immutable
set search_path = quiz, extensions, pg_temp as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    unaccent(lower(coalesce(t, ''))),
    '[&+]|\m(and|og)\M', ' ', 'g'), '[''’`´]', '', 'g'), '[^a-z0-9]+', ' ', 'g'), '^\s*the\s+', '')
$$;

create function quiz.variants(t text) returns text[] language sql immutable
set search_path = quiz, extensions, pg_temp as $$
  with base as (select trim(coalesce(t, '')) as r),
  cut as (
    select r from base
    union select regexp_replace(r, '\s[-–]\s.*(remaster|live|radio|single|version|mono|stereo|edit|mix|\d{4}).*$', '', 'i') from base
    union select regexp_replace(r, '\s*[([]?\m(feat|ft|featuring)\M\.?.*$', '', 'i') from base
  ),
  paren as (select r from cut union select regexp_replace(r, '\s*[([][^)\]]*[)\]]\s*', ' ', 'g') from cut)
  select coalesce(array_agg(distinct v) filter (where v <> ''), '{}') from (
    select coalesce(nullif(replace(squash(r), ' ', ''), ''), lower(trim(r))) v from paren) x
$$;

-- Redigeringsafstand, hvor to ombyttede nabobogstaver tæller som én fejl.
create function quiz.distance(a text, b text) returns int language plpgsql immutable
set search_path = quiz, extensions, pg_temp as $$
declare
  la int := length(a); lb int := length(b); p2 int[]; p1 int[]; c int[]; i int; j int; cost int; v int;
begin
  if a = b then return 0; end if;
  if abs(la - lb) > 3 or la > 120 or lb > 120 then return 99; end if;
  p1 := array(select g from generate_series(0, lb) g);
  for i in 1..la loop
    c := array[i];
    for j in 1..lb loop
      cost := case when substr(a, i, 1) = substr(b, j, 1) then 0 else 1 end;
      v := least(p1[j + 1] + 1, c[j] + 1, p1[j] + cost);
      if i > 1 and j > 1 and substr(a, i, 1) = substr(b, j - 1, 1) and substr(a, i - 1, 1) = substr(b, j, 1) then
        v := least(v, p2[j - 1] + 1);
      end if;
      c := c || v;
    end loop;
    p2 := p1; p1 := c;
  end loop;
  return p1[lb + 1];
end $$;

create function quiz.text_match(guess text, answer text) returns boolean language plpgsql immutable
set search_path = quiz, extensions, pg_temp as $$
declare g text; f text; tol int;
begin
  if coalesce(trim(guess), '') = '' or coalesce(trim(answer), '') = '' then return false; end if;
  foreach f in array variants(answer) loop
    foreach g in array variants(guess) loop
      if g = f then return true; end if;
      -- Korte navne skal være præcise, og tal må aldrig gættes "næsten".
      tol := case when length(f) <= 4 then 0 when length(f) <= 8 then 1 when length(f) <= 15 then 2 else 3 end;
      if tol > 0 and regexp_replace(g, '\D', '', 'g') = regexp_replace(f, '\D', '', 'g')
         and distance(g, f) <= tol then return true; end if;
    end loop;
  end loop;
  return false;
end $$;

---------------------------------------------------------------- spørgsmålskonfiguration

create function quiz.clean_config(c jsonb) returns jsonb language plpgsql immutable
set search_path = quiz, extensions, pg_temp as $$
declare
  music text[] := array['title','artist','year','album','extra'];
  k text; flds jsonb := '{}'; pts jsonb := '{}'; g text[]; b text[]; r text[]; lim int; tol int;
begin
  c := coalesce(c, '{}');
  foreach k in array music || array['own_year','anecdote'] loop
    flds := flds || jsonb_build_object(k, jsonb_build_object(
      'on', coalesce((c #>> array['fields', k, 'on'])::boolean, false),
      'req', coalesce((c #>> array['fields', k, 'on'])::boolean, false)
             and coalesce((c #>> array['fields', k, 'req'])::boolean, false)));
  end loop;
  -- pred_* er point til ejeren: pr. deltager for personen, og for det rigtige antal i musikken.
  foreach k in array music || array['person','year_near','pred_person'] || (select array_agg('pred_' || m) from unnest(music) m) loop
    pts := pts || jsonb_build_object(k, least(greatest(coalesce((c #>> array['points', k])::int,
      case k when 'person' then 3 when 'year_near' then 1 when 'pred_person' then 1 else 2 end), 0), 100));
  end loop;
  select coalesce(array_agg(x), '{}') into g from jsonb_array_elements_text(coalesce(c -> 'guess', '[]')) x
    where x = any (music || 'person'::text) and (x = 'person' or (flds #>> array[x, 'on'])::boolean);
  select coalesce(array_agg(x), '{}') into b from jsonb_array_elements_text(coalesce(c -> 'before', '[]')) x
    where x = any (music || array['own_year','anecdote']) and not x = any (g);
  select coalesce(array_agg(x order by o), '{}') into r from (
    select x, min(o) o from jsonb_array_elements_text(coalesce(c -> 'reveal', '[]')) with ordinality t(x, o)
    where x = any (music || array['own_year','anecdote','person']) and not x = any (b) group by x) s;
  -- Alt, der gættes på, skal også afsløres. Personen afsløres altid.
  select r || coalesce(array_agg(x), '{}') into r from unnest(g) x where not x = any (r) and x <> 'person';
  if not 'person' = any (r) then r := r || 'person'::text; end if;
  lim := nullif(c ->> 'time_limit', '')::int;
  tol := coalesce(nullif(c ->> 'year_tolerance', '')::int, 1);
  return jsonb_build_object(
    'fields', flds, 'points', pts, 'guess', to_jsonb(g), 'before', to_jsonb(b), 'reveal', to_jsonb(r),
    'icon', left(coalesce(c ->> 'icon', ''), 8),
    'own_year_label', left(coalesce(nullif(trim(c ->> 'own_year_label'), ''), 'Hvilket år skete det for dig?'), 160),
    'extra_label', left(coalesce(nullif(trim(c ->> 'extra_label'), ''), 'Ekstra spørgsmål'), 160),
    'extra_guess', left(coalesce(nullif(trim(c ->> 'extra_guess'), ''), 'Hvad svarede personen?'), 160),
    'music_search', coalesce((c ->> 'music_search')::boolean, true),
    'anecdote_label', left(coalesce(nullif(trim(c ->> 'anecdote_label'), ''), 'Fortæl historien bag'), 160),
    'year_tolerance', least(greatest(tol, 0), 50),
    'time_limit', case when lim is null or lim <= 0 then null else least(greatest(lim, 10), 1800) end);
end $$;

create function quiz.has_val(v jsonb, k text) returns boolean language sql immutable
set search_path = quiz, extensions, pg_temp as $$ select coalesce(trim(v ->> k), '') <> '' $$;

create function quiz.missing_fields(cfg jsonb, v jsonb) returns text[] language sql immutable
set search_path = quiz, extensions, pg_temp as $$
  select coalesce(array_agg(k), '{}') from jsonb_each(cfg -> 'fields') f(k, s)
  where (s ->> 'on')::boolean and (s ->> 'req')::boolean and not has_val(coalesce(v, '{}'), k)
$$;

-- Startindhold for nye arrangementer. Alt kan redigeres i appen.
create function quiz.seed_questions(p_event uuid) returns void language plpgsql
set search_path = quiz, extensions, pg_temp as $$
declare base jsonb := '{"fields":{"artist":{"on":true,"req":true},"title":{"on":true,"req":true},"year":{"on":true},"anecdote":{"on":true}},"guess":["title","artist","year","person"],"before":["anecdote","own_year"],"reveal":["year","artist","title","person"]}';
begin
  insert into questions (event_id, position, title, prompt, help, config)
  select p_event, n, t, p, '', clean_config(base || jsonb_build_object('icon', i, 'anecdote_label', a)
    -- Året, hvor gæsten fik pladen, er noget andet end sangens udgivelsesår.
    || case when n = 1 then '{"own_year_label":"Cirka hvilket år fik du den?","fields":{"artist":{"on":true,"req":true},"title":{"on":true,"req":true},"album":{"on":true},"year":{"on":true},"own_year":{"on":true},"anecdote":{"on":true}}}'::jsonb else '{}' end)
  from (values
    (1, '💿', 'Min musikalske debut', 'Hvilken plade, kassette eller CD var den første, du selv købte eller ønskede dig? Vælg dit yndlingsnummer fra den, og angiv cirka hvilket år du fik den.', 'Hvad er historien bag?'),
    (2, '🎓', 'Ung og udødelig', 'Hvilken sang bringer dig øjeblikkeligt tilbage til gymnasietiden eller dine ungdomsår?', 'Hvad er historien bag?'),
    (3, '🙈', 'Guilty pleasure', 'Hvilken sang elsker du, selvom den måske ikke helt passer til det image, du forsøger at opretholde?', 'Hvad er din undskyldning?'),
    (4, '💋', 'Forførelsens kunst', 'Hvilket nummer ville du sætte på, hvis du skulle forføre en person, du var tiltrukket af?', 'Har det virket?'),
    (5, '🔥', 'Min indre stripper', 'Hvis du skulle optræde med et stripshow, hvilket nummer ville du så vælge?', 'Beskriv showet, hvis du tør'),
    (6, '💔', 'Med knust hjerte', 'Hvilken sang har du hørt på repeat, mens du dyrkede din hjertesorg?', 'Hvad er historien bag?'),
    (7, '🪩', 'Når hæmningerne forsvinder', 'Hvilket nummer får dig til at danse på en måde, du helst ikke vil have filmet?', 'Hvordan ser det ud?'),
    (8, '😳', 'Mit livs walk of shame', 'Hvilken sang ville være den perfekte underlægningsmusik til et af dit livs mest pinlige øjeblikke?', 'Hvad skete der?'),
    (9, '❤️', 'Den der slap væk', 'Hvilken sang minder dig om en gammel forelskelse, du aldrig helt har glemt?', 'Hvad er historien bag?'),
    (10, '🎤', 'Min indre verdensstjerne', 'Hvis du havde en fantastisk sangstemme og skulle optræde foran 50.000 mennesker, hvilket nummer ville du vælge?', 'Beskriv din entré'),
    (11, '😈', 'Mig uden filter', 'Hvilken sangtitel beskriver en side af din personlighed, som de færreste kender?', 'Uddyb gerne, uden at afsløre dig selv'),
    (12, '🍾', 'En nat jeg aldrig glemmer', 'Hvilken sang forbinder du med en af de vildeste eller mest mindeværdige fester i dit liv?', 'Hvad skete der?'),
    (13, '⚰️', 'Exit med stil', 'Hvilket nummer skal spilles til din begravelse? Du bestemmer selv, om gæsterne skal græde, grine eller danse.', 'Hvad skal gæsterne gøre imens?'),
    (14, '⏳', 'Min musikalske tidsmaskine', 'Hvis du kunne rejse tilbage i tiden og opleve én kunstner live på højden af karrieren, hvem skulle det så være, og hvilket nummer ville du helst høre?', 'Hvor og hvornår?'),
    (15, '🥂', 'Mit alter ego i 2027', 'Forestil dig, at du træder ind i 2027 som en mere modig, glamourøs og kompromisløs udgave af dig selv. Hvilken sang skal spille, når du gør din entré?', 'Beskriv dit alter ego')
  ) v(n, i, t, p, a);
end $$;

create function quiz.new_event(p_name text, p_subtitle text, p_date date, p_guests int, p_demo boolean)
returns uuid language plpgsql set search_path = quiz, extensions, pg_temp as $$
declare e uuid;
begin
  insert into events (code, name, subtitle, event_date, expected_guests, is_demo, display_token, dj_token)
  values (random_code(6), left(trim(p_name), 120), left(coalesce(p_subtitle, ''), 200), p_date,
          coalesce(p_guests, 12), p_demo, random_token(), random_token()) returning id into e;
  perform seed_questions(e);
  return e;
end $$;

---------------------------------------------------------------- runder og besvarelser

-- En besvarelse er klar til quizzen, når den har musik og alle obligatoriske felter er udfyldt.
create function quiz.eligible(cfg jsonb, v jsonb) returns boolean language sql immutable
set search_path = quiz, extensions, pg_temp as $$
  select coalesce(v, '{}') <> '{}' and (has_val(v, 'artist') or has_val(v, 'title') or has_val(v, 'album'))
    and cardinality(missing_fields(cfg, v)) = 0
$$;

-- Planlægger rækkefølgen af de besvarelser i køen, som endnu ikke har været vist.
-- Hvert trin vælger den besvarelse, der koster mindst:
--   samme person to gange i træk undgås næsten for enhver pris,
--   personer og kategorier, der er vist mest, må vente,
--   og et tilfældigt bidrag gør, at man ikke kan regne ud, hvem der mangler.
create function quiz.plan_queue(p_queue uuid) returns void language plpgsql
set search_path = quiz, extensions, pg_temp as $$
declare
  ids uuid[]; slots int[]; seen_o jsonb := '{}'; seen_q jsonb := '{}'; left_o jsonb := '{}';
  o1 text; o2 text; q1 text; q2 text; q3 text; pick record; i int; n int; ev uuid; demo boolean;
begin
  select array_agg(id), array_agg(position order by position), count(*) into ids, slots, n
    from entries where queue = p_queue and phase = 'pending';
  if n is null or n = 0 then return; end if;
  select event_id into ev from entries where id = ids[1];
  select is_demo into demo from events where id = ev;
  select coalesce(jsonb_object_agg(owner_id, c), '{}') into seen_o from
    (select owner_id, count(*) c from entries where event_id = ev and phase not in ('pending','skipped') group by 1) x;
  select coalesce(jsonb_object_agg(question_id, c), '{}') into seen_q from
    (select question_id, count(*) c from entries where event_id = ev and phase not in ('pending','skipped') group by 1) x;
  select jsonb_object_agg(owner_id, c) into left_o from (select owner_id, count(*) c from entries where id = any (ids) group by 1) x;
  -- De senest viste, så overgangen mellem gammel og ny plan også bliver god.
  select (array_agg(owner_id))[1], (array_agg(owner_id))[2], (array_agg(question_id))[1], (array_agg(question_id))[2], (array_agg(question_id))[3]
    into o1, o2, q1, q2, q3 from (select owner_id, question_id from entries
      where queue = p_queue and phase not in ('pending') order by position desc limit 3) x;
  for i in 1..n loop
    select e.id, e.owner_id::text o, e.question_id::text q into pick from entries e where e.id = any (ids)
    order by
      (case when e.owner_id::text = o1 then 1000 else 0 end)
      -- Har én person over halvdelen af resten, skal vedkommende til nu for at undgå en lang stime til sidst.
      -- I demoen kommer egne svar fra rigtige deltagere først, så ejerrollen kan prøves med det samme.
      - (case when demo and not (select is_fake from participants where id = e.owner_id) then 700 else 0 end)
      - (case when (left_o ->> e.owner_id::text)::int * 2 > n - i + 1 then 500 else 0 end)
      + (case when e.owner_id::text = o2 then 12 else 0 end)
      + (case when e.question_id::text = q1 then 45 else 0 end)
      + (case when e.question_id::text = q2 then 15 else 0 end)
      + (case when e.question_id::text = q3 then 6 else 0 end)
      + 10 * coalesce((seen_o ->> e.owner_id::text)::int, 0)
      + 3 * coalesce((seen_q ->> e.question_id::text)::int, 0)
      + random() * 14
    limit 1;
    update entries set position = slots[i] where id = pick.id;
    ids := array_remove(ids, pick.id);
    seen_o := seen_o || jsonb_build_object(pick.o, coalesce((seen_o ->> pick.o)::int, 0) + 1);
    seen_q := seen_q || jsonb_build_object(pick.q, coalesce((seen_q ->> pick.q)::int, 0) + 1);
    left_o := left_o || jsonb_build_object(pick.o, (left_o ->> pick.o)::int - 1);
    o2 := o1; o1 := pick.o; q3 := q2; q2 := q1; q1 := pick.q;
  end loop;
end $$;

-- Samler nye besvarelser op. p_queue er arrangementets id (blandet pulje) eller et kategori-id (runde).
-- Rækkefølgen ændres kun, når der er kommet nyt til, og kun for besvarelser, der ikke har været vist.
create function quiz.sync_queue(p_event uuid, p_queue uuid) returns void language plpgsql
set search_path = quiz, extensions, pg_temp as $$
declare top int; added int; moved int;
begin
  select coalesce(max(position), 0) into top from entries where queue = p_queue;
  -- Uspillede besvarelser følger med, hvis man skifter mellem pulje og runder.
  with m as (select e.id, top + row_number() over (order by e.id) as pos from entries e
    where e.event_id = p_event and e.queue <> p_queue and e.phase = 'pending' and (p_queue = p_event or e.question_id = p_queue))
  update entries e set queue = p_queue, position = m.pos from m where e.id = m.id;
  get diagnostics moved = row_count;
  insert into entries (event_id, question_id, answer_id, owner_id, queue, position)
  select a.event_id, a.question_id, a.id, a.participant_id, p_queue, top + moved + row_number() over (order by a.id)
  from answers a join questions q on q.id = a.question_id
  where a.event_id = p_event and (p_queue = p_event or a.question_id = p_queue) and q.active and q.deleted_at is null
    and not exists (select 1 from entries e where e.answer_id = a.id) and eligible(q.config, a.vals);
  get diagnostics added = row_count;
  if added + moved > 0 then perform plan_queue(p_queue); end if;
end $$;

create function quiz.open_entry(p_entry uuid) returns void language plpgsql
set search_path = quiz, extensions, pg_temp as $$
declare e entries; ev events; cfg jsonb; f jsonb; c text[]; s text[]; b text[];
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
    update entries set phase = 'guessing', step = 0, part = 1,
      parts = (case when 'person' = any (c) then array['person'] else '{}' end) || (case when cardinality(array_remove(c, 'person')) > 0 then array['music'] else '{}' end),
      facit = f, cats = c, steps = s, before = b, remaining_ms = null,
      deadline = case when (cfg ->> 'time_limit') is null then null
                      else now() + make_interval(secs => (cfg ->> 'time_limit')::int) end
    where id = p_entry;
  end if;
  update events set screen = 'entry', current_queue = e.queue, current_entry = p_entry, return_screen = null, compare = false,
    music_status = 'idle', music_started_at = null, music_elapsed_ms = 0 where id = e.event_id;
end $$;

create function quiz.is_correct(e quiz.entries, cat text, g jsonb, tol int) returns boolean language plpgsql stable
set search_path = quiz, extensions, pg_temp as $$
declare v text := g ->> cat;
begin
  if coalesce(trim(v), '') = '' then return false; end if;
  if cat = 'person' then return v = e.owner_id::text; end if;
  if exists (select 1 from jsonb_array_elements_text(coalesce(e.accepted -> cat, '[]')) x where squash(x) = squash(v))
    then return true; end if;
  if cat = 'year' then return v ~ '^\d{4}$' and abs(v::int - (e.facit ->> 'year')::int) <= tol; end if;
  if text_match(v, e.facit ->> cat) then return true; end if;
  if cat = 'artist' then
    return exists (select 1 from jsonb_array_elements_text(coalesce(e.facit -> 'artists', '[]')) x where text_match(v, x));
  end if;
  return false;
end $$;

-- Er gættet helt rigtigt? En rettelse fra quizmasteren går forud. Årstal skal være præcise.
create function quiz.hit(e quiz.entries, cat text, p_guest uuid, g jsonb, cfg jsonb) returns boolean language sql stable
set search_path = quiz, extensions, pg_temp as $$
  select coalesce((select o.points > 0 and o.points >= (cfg #>> array['points', cat])::int from score_overrides o
    where o.entry_id = e.id and o.participant_id = p_guest and o.category = cat), is_correct(e, cat, g, 0))
$$;

-- Et persongæt er gyldigt, når det peger på en deltager.
create function quiz.valid_person(g jsonb) returns boolean language sql immutable
set search_path = quiz, extensions, pg_temp as $$ select jsonb_typeof(g -> 'person') = 'string' $$;

-- Ejerens forudsigelse af hver enkelt. Den, der ikke har gættet, er ikke med.
create function quiz.person_predictions(p_entry uuid) returns table (id uuid, name text, predicted boolean, actual boolean, points int)
language sql stable set search_path = quiz, extensions, pg_temp as $$
  select x.id, x.name, x.predicted, x.actual,
    case when x.predicted = x.actual then x.pt else 0 end
  from (select p.id, p.name, (o.vals #>> array['person', p.id::text])::boolean predicted,
      hit(e, 'person', p.id, g.vals, q.config) actual, (q.config #>> '{points,pred_person}')::int pt,
      jsonb_typeof(o.vals -> 'person') = 'object' answered
    from entries e join questions q on q.id = e.question_id
    join guesses g on g.entry_id = e.id and g.participant_id <> e.owner_id and valid_person(g.vals)
    join participants p on p.id = g.participant_id
    left join guesses o on o.entry_id = e.id and o.participant_id = e.owner_id
    where e.id = p_entry and 'person' = any (e.cats)) x
  -- Kom en deltager til, efter at ejeren havde svaret, tæller vedkommende ikke med.
  where not (coalesce(x.answered, false) and x.predicted is null)
$$;

create function quiz.music_predictions(p_entry uuid) returns table (category text, predicted int, actual int, points int, possible int)
language sql stable set search_path = quiz, extensions, pg_temp as $$
  select x.c, x.predicted, x.actual, case when x.predicted = x.actual then x.pt else 0 end, x.pt
  from (select c, ord, (o.vals ->> c)::int predicted, (q.config #>> array['points', 'pred_' || c])::int pt,
      (select count(*)::int from guesses g where g.entry_id = e.id and g.participant_id <> e.owner_id
        and hit(e, c, g.participant_id, g.vals, q.config)) actual
    from entries e join questions q on q.id = e.question_id cross join lateral unnest(e.cats) with ordinality u(c, ord)
    left join guesses o on o.entry_id = e.id and o.participant_id = e.owner_id
    where e.id = p_entry and c <> 'person') x order by x.ord
$$;

-- Kan køres vilkårligt mange gange med samme resultat.
create function quiz.score_entry(p_entry uuid) returns void language plpgsql
set search_path = quiz, extensions, pg_temp as $$
declare e entries; cfg jsonb;
begin
  select * into e from entries where id = p_entry for update;
  if e.facit is null then return; end if;
  select config into cfg from questions where id = e.question_id;
  delete from scores where entry_id = p_entry;
  insert into scores (entry_id, participant_id, role, category, points, possible)
  select e.id, g.participant_id, 'guest', c,
    case when is_correct(e, c, g.vals, 0) then (cfg #>> array['points', c])::int
         when c = 'year' and is_correct(e, c, g.vals, (cfg ->> 'year_tolerance')::int)
           then least((cfg #>> '{points,year_near}')::int, (cfg #>> '{points,year}')::int)
         else 0 end, (cfg #>> array['points', c])::int
  from guesses g cross join unnest(e.cats) c
  where g.entry_id = e.id and g.participant_id <> e.owner_id;
  insert into scores (entry_id, participant_id, role, category, points, possible)
  select e.id, e.owner_id, 'owner', 'person', coalesce(sum(points), 0), count(*) * (cfg #>> '{points,pred_person}')::int
    from person_predictions(e.id) having 'person' = any (e.cats)
  union all select e.id, e.owner_id, 'owner', category, points, possible from music_predictions(e.id);
end $$;

create function quiz.points_table(p_event uuid)
returns table (entry_id uuid, question_id uuid, session_no int, participant_id uuid, role text, category text, points int, possible int)
language sql stable set search_path = quiz, extensions, pg_temp as $$
  select e.id, e.question_id, e.session_no, p.id, 'guest', c.cat,
    coalesce(o.points, s.points, 0), (q.config #>> array['points', c.cat])::int
  from entries e
  join questions q on q.id = e.question_id
  cross join lateral unnest(e.cats) c(cat)
  join participants p on p.event_id = e.event_id and p.id <> e.owner_id
  left join scores s on s.entry_id = e.id and s.participant_id = p.id and s.category = c.cat
  left join score_overrides o on o.entry_id = e.id and o.participant_id = p.id and o.category = c.cat
  where e.event_id = p_event and e.phase = 'done'
  union all
  select e.id, e.question_id, e.session_no, s.participant_id, 'owner', s.category, s.points, s.possible
  from entries e join scores s on s.entry_id = e.id and s.role = 'owner' where e.event_id = p_event and e.phase = 'done'
$$;

-- Den normaliserede score:
--   score = egen gætteandel + (andel af runderne, hvor man var ejer) * (egen ejerandel - alle ejeres gennemsnit)
-- En ejer, der forudsiger som gennemsnittet, får hverken fordel eller ulempe, uanset hvor mange af ens sange der blev trukket.
-- Uden egne sange er scoren blot gætteandelen, så man kan vinde uden at have fået sin musik spillet.
create function quiz.standings(p_event uuid, p_question uuid default null, p_session int default null) returns jsonb language sql stable
set search_path = quiz, extensions, pg_temp as $$
  with x as materialized (select * from points_table(p_event) where (p_question is null or question_id = p_question) and (p_session is null or session_no = p_session)),
  t as (
    select p.id, p.name,
      coalesce(sum(x.points), 0)::int total, coalesce(sum(x.possible), 0)::int total_max,
      coalesce(sum(x.points) filter (where role = 'guest'), 0)::int guest, coalesce(sum(x.possible) filter (where role = 'guest'), 0)::int guest_max,
      coalesce(sum(x.points) filter (where role = 'owner'), 0)::int owner, coalesce(sum(x.possible) filter (where role = 'owner'), 0)::int owner_max,
      coalesce(sum(x.points) filter (where role = 'guest' and category <> 'person'), 0)::int music,
      coalesce(sum(x.possible) filter (where role = 'guest' and category <> 'person'), 0)::int music_max,
      coalesce(sum(x.points) filter (where role = 'guest' and category = 'person'), 0)::int person,
      coalesce(sum(x.possible) filter (where role = 'guest' and category = 'person'), 0)::int person_max,
      coalesce(sum(x.points) filter (where role = 'owner' and category = 'person'), 0)::int op,
      coalesce(sum(x.possible) filter (where role = 'owner' and category = 'person'), 0)::int op_max,
      count(distinct entry_id) filter (where role = 'owner')::int owned, count(distinct entry_id)::int played
    from participants p left join x on x.participant_id = p.id
    where p.event_id = p_event and (p.active or exists (select 1 from guesses g where g.participant_id = p.id))
    group by p.id, p.name),
  a as (select sum(guest)::numeric / nullif(sum(guest_max), 0) g, sum(owner)::numeric / nullif(sum(owner_max), 0) o,
      sum(person)::numeric / nullif(sum(person_max), 0) p, sum(op)::numeric / nullif(sum(op_max), 0) opg from t),
  n as (select t.*, guest::numeric / nullif(guest_max, 0) guest_score, owner::numeric / nullif(owner_max, 0) owner_score,
      round(least(1, greatest(0, coalesce(guest::numeric / nullif(guest_max, 0), a.g, 0)
        + coalesce(owned::numeric / nullif(played, 0) * (owner::numeric / nullif(owner_max, 0) - a.o), 0))), 4) score,
      round(coalesce(music::numeric / nullif(music_max, 0), 0), 4) music_score,
      round(least(1, greatest(0, coalesce(person::numeric / nullif(person_max, 0), a.p, 0)
        + coalesce(owned::numeric / nullif(played, 0) * (op::numeric / nullif(op_max, 0) - a.opg), 0))), 4) person_score
    from t, a),
  m as (select ranking = 'percent' pct from events where id = p_event),
  r as (select n.*, rank() over (order by case when m.pct then score else total end desc) rank,
      rank() over (order by case when m.pct then music_score else music end desc) music_rank,
      rank() over (order by case when m.pct then person_score else person + op end desc) person_rank from n, m)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'rank', rank, 'music_rank', music_rank,
    'person_rank', person_rank, 'total', total, 'total_max', total_max, 'music', music, 'music_max', music_max,
    'person', person, 'person_max', person_max, 'guest', guest, 'guest_max', guest_max, 'guest_score', round(guest_score, 4),
    'owner', owner, 'owner_max', owner_max, 'owner_score', round(owner_score, 4), 'owned', owned,
    'score', score, 'music_score', music_score, 'person_score', person_score) order by rank, name), '[]') from r
$$;

create function quiz.winners(p_event uuid, p_key text, p_session int default null) returns jsonb language sql stable
set search_path = quiz, extensions, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', x ->> 'name', 'points', x -> p_key, 'max', x -> (p_key || '_max'),
      'score', x -> (case p_key when 'total' then 'score' else p_key || '_score' end)) order by x ->> 'name'), '[]')
  from jsonb_array_elements(standings(p_event, null, p_session)) x
  where (x ->> (case p_key when 'total' then 'rank' else p_key || '_rank' end))::int = 1
    and (x ->> p_key)::int + case when p_key = 'person' then (x ->> 'owner')::int else 0 end > 0
$$;

create function quiz.session_public(ev quiz.events) returns jsonb language sql stable
set search_path = quiz, extensions, pg_temp as $$
  select jsonb_build_object('no', ev.session_no, 'closed', ev.session_closed,
    'played', (select count(*) from entries where event_id = ev.id and session_no = ev.session_no and phase = 'done'),
    'winners', winners(ev.id, 'total', ev.session_no), 'standings', standings(ev.id, null, ev.session_no))
$$;

-- Må kun sendes ud, når besvarelsen er helt afsløret.
create function quiz.owner_review(p_entry uuid) returns jsonb language sql stable
set search_path = quiz, extensions, pg_temp as $$
  select jsonb_build_object('owner', (select name from participants where id = e.owner_id),
    'answered', exists (select 1 from guesses where entry_id = e.id and participant_id = e.owner_id),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'predicted', predicted, 'actual', actual, 'points', points) order by name), '[]') from person_predictions(e.id)),
    'music', (select coalesce(jsonb_agg(to_jsonb(m)), '[]') from music_predictions(e.id) m),
    'points', (select coalesce(sum(points), 0) from scores where entry_id = e.id and role = 'owner'),
    'possible', (select coalesce(sum(possible), 0) from scores where entry_id = e.id and role = 'owner'))
  from entries e where e.id = p_entry and e.phase = 'done'
$$;

---------------------------------------------------------------- hvad må vises lige nu

create function quiz.shown(e quiz.entries) returns jsonb language plpgsql stable
set search_path = quiz, extensions, pg_temp as $$
declare
  open_steps text[] := e.steps[e.step + 1 :]; shown text[] := e.before || e.steps[1 : e.step];
  music text[] := array['artist','title','album']; res jsonb := '{}'; k text; all_music boolean;
begin
  if e.facit is null then return '{}'; end if;
  all_music := not (open_steps && music)
    and (e.phase = 'done' or shown @> array(select m from unnest(array['artist','title']) m where has_val(e.facit, m)));
  foreach k in array array['artist','title','album','year','extra','own_year','anecdote'] loop
    if has_val(e.facit, k) and (k = any (shown) or e.phase = 'done') then
      res := res || jsonb_build_object(k, e.facit -> k);
    end if;
  end loop;
  if all_music and has_val(e.facit, 'cover') then res := res || jsonb_build_object('cover', e.facit -> 'cover'); end if;
  if 'person' = any (shown) then
    res := res || jsonb_build_object('person', (select name from participants where id = e.owner_id));
  end if;
  return res;
end $$;

create function quiz.entry_public(p_entry uuid) returns jsonb language sql stable
set search_path = quiz, extensions, pg_temp as $$
  select jsonb_build_object('id', e.id,
    'number', (select count(*) from entries x where x.queue = e.queue and x.position <= e.position),
    'total', (select count(*) from entries x where x.queue = e.queue),
    'category', jsonb_build_object('title', q.title, 'prompt', q.prompt, 'points', q.config -> 'points',
      'year_tolerance', q.config -> 'year_tolerance', 'anecdote_label', q.config -> 'anecdote_label',
      'own_year_label', q.config -> 'own_year_label', 'icon', q.config -> 'icon',
      'extra_guess', q.config -> 'extra_guess'),
    'phase', e.phase, 'part', e.parts[e.part], 'parts', e.parts, 'cats', e.cats, 'steps', e.steps, 'step', e.step, 'deadline', e.deadline, 'remaining_ms', e.remaining_ms,
    'shown', shown(e),
    'guessed', (select count(*) from guesses g join participants p on p.id = g.participant_id
                where g.entry_id = e.id and e.parts[e.part] = any (g.confirmed) and p.active),
    'expected', (select count(*) from participants p where p.event_id = e.event_id and p.active))
  from entries e join questions q on q.id = e.question_id where e.id = p_entry
$$;

create function quiz.queue_public(p_event uuid, p_queue uuid) returns jsonb language sql stable
set search_path = quiz, extensions, pg_temp as $$
  with a as (
    -- Klar til køen: allerede i den, eller endnu ikke brugt noget sted.
    select a.participant_id, a.question_id, e.phase from answers a
    join questions q on q.id = a.question_id left join entries e on e.answer_id = a.id
    where a.event_id = p_event and (p_queue = p_event or a.question_id = p_queue)
      and (e.queue = p_queue or ((e.id is null or e.phase = 'pending') and q.active and q.deleted_at is null and eligible(q.config, a.vals))))
  select jsonb_build_object('id', p_queue, 'kind', case when p_queue = p_event then 'pool' else 'round' end,
    'title', case when p_queue = p_event then 'Den blandede pulje' else (select title from questions where id = p_queue) end,
    'prompt', case when p_queue = p_event then '' else (select prompt from questions where id = p_queue) end,
    'total', count(*), 'played', count(*) filter (where phase = 'done'),
    'skipped', count(*) filter (where phase = 'skipped'),
    'remaining', count(*) filter (where phase is null or phase not in ('done','skipped')),
    'people', count(distinct participant_id), 'categories', count(distinct question_id)) from a
$$;

create function quiz.event_public(ev quiz.events) returns jsonb language sql stable
set search_path = quiz, extensions, pg_temp as $$
  select jsonb_build_object('id', ev.id, 'code', ev.code, 'name', ev.name,
    'headline', coalesce(nullif(ev.headline, ''), ev.name), 'subtitle', ev.subtitle, 'date', ev.event_date,
    'is_demo', ev.is_demo, 'status', ev.status, 'paused', ev.paused, 'submissions_open', ev.submissions_open,
    'screen', ev.screen, 'finale_step', ev.finale_step, 'version', ev.flow_version, 'ranking', ev.ranking,
    'compare', ev.compare, 'session_no', ev.session_no, 'mode', ev.mode, 'min_answers', ev.min_answers, 'min_required', ev.min_required,
    'recommended_answers', ev.recommended_answers, 'music_status', ev.music_status, 'now', clock_timestamp())
$$;

create function quiz.finale_public(ev quiz.events) returns jsonb language sql stable
set search_path = quiz, extensions, pg_temp as $$
  select case when ev.screen <> 'finale' then null else
    (case when ev.finale_step >= 1 then jsonb_build_object('person', winners(ev.id, 'person')) else '{}' end)
    || (case when ev.finale_step >= 2 then jsonb_build_object('music', winners(ev.id, 'music')) else '{}' end)
    || (case when ev.finale_step >= 3 then jsonb_build_object('total', winners(ev.id, 'total')) else '{}' end) end
$$;

create function quiz.board_visible(ev quiz.events) returns boolean language sql stable
set search_path = quiz, extensions, pg_temp as
$$ select ev.screen = 'scoreboard' or (ev.screen = 'finale' and ev.finale_step >= 4) $$;

---------------------------------------------------------------- adgangskontrol

create function quiz.require_admin(p_session text) returns void language plpgsql
set search_path = quiz, extensions, pg_temp as $$
begin
  if p_session is null or not exists (select 1 from admin_sessions where token_hash = hash(p_session) and expires_at > now())
    then raise exception 'NOT_ADMIN' using errcode = 'P0001'; end if;
end $$;

create function quiz.require_guest(p_token text) returns quiz.participants language plpgsql
set search_path = quiz, extensions, pg_temp as $$
declare p participants;
begin
  select * into p from participants where token_hash = hash(coalesce(p_token, ''));
  if p.id is null then raise exception 'UNKNOWN_GUEST' using errcode = 'P0001'; end if;
  return p;
end $$;
