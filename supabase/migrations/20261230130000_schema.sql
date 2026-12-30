-- Soundtracket til vores liv: datamodel.
-- Alle tabeller ligger i skemaet "quiz", som ikke er eksponeret via API'et.
-- Klienter har ingen direkte tabeladgang; al adgang går gennem funktionerne i "public".

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists unaccent with schema extensions;

create schema if not exists quiz;
revoke all on schema quiz from public;

create table quiz.admin_account (
  id boolean primary key default true check (id),
  password_hash text,
  setup_code_hash text,
  updated_at timestamptz not null default now()
);
insert into quiz.admin_account default values;

create table quiz.admin_sessions (
  token_hash text primary key,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days'
);

create table quiz.login_failures (
  id bigint generated always as identity primary key,
  at timestamptz not null default now()
);

create table quiz.events (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (length(name) between 1 and 120),
  headline text not null default '',   -- overskrift til gæsterne; tom = arrangementets navn
  subtitle text not null default '',
  welcome text not null default '',
  event_date date,
  expected_guests int not null default 12 check (expected_guests between 1 and 60),
  is_demo boolean not null default false,
  submissions_open boolean not null default true,
  status text not null default 'open' check (status in ('open','live','finished')),
  paused boolean not null default false,
  screen text not null default 'lobby'
    check (screen in ('lobby','round_intro','entry','round_done','scoreboard','session','finale')),
  return_screen text,
  current_queue uuid,        -- arrangementets id = den blandede pulje; ellers et kategori-id
  current_entry uuid,
  finale_step int not null default 0,
  compare boolean not null default false,          -- viser ejerens forudsigelser på storskærmen
  session_no int not null default 1,               -- en session er en del af aftenen med sin egen vinder
  session_closed boolean not null default false,
  flow_version bigint not null default 1,
  music_status text not null default 'idle' check (music_status in ('idle','playing','paused')),
  music_started_at timestamptz,
  music_elapsed_ms int not null default 0,
  music_seconds int check (music_seconds between 5 and 600),
  mode text not null default 'pool' check (mode in ('pool','rounds')),
  min_answers int not null default 3 check (min_answers between 0 and 30),
  min_required boolean not null default false,
  recommended_answers int not null default 5 check (recommended_answers between 0 and 30),
  ranking text not null default 'percent' check (ranking in ('percent','points')),
  display_token text not null unique,
  dj_token text not null unique,
  display_seen_at timestamptz,
  dj_seen_at timestamptz,
  created_at timestamptz not null default now()
);

create table quiz.questions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references quiz.events on delete cascade,
  position int not null,
  title text not null check (length(title) between 1 and 160),
  prompt text not null default '',
  help text not null default '',
  active boolean not null default true,
  config jsonb not null,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create index on quiz.questions (event_id, position);

create table quiz.participants (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references quiz.events on delete cascade,
  name text not null check (length(name) between 1 and 40),
  name_key text not null,
  token_hash text not null unique,
  submitted_at timestamptz,
  active boolean not null default true,
  is_fake boolean not null default false,
  last_seen timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (event_id, name_key)
);

create table quiz.answers (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references quiz.events on delete cascade,
  question_id uuid not null references quiz.questions on delete cascade,
  participant_id uuid not null references quiz.participants on delete cascade,
  vals jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  unique (question_id, participant_id)
);
create index on quiz.answers (event_id);
create index on quiz.answers (participant_id);

-- En "entry" er én besvarelse i den gemte, tilfældige rækkefølge.
-- answer_id er unik, så samme besvarelse aldrig kan komme på to gange.
create table quiz.entries (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references quiz.events on delete cascade,
  question_id uuid not null references quiz.questions on delete cascade,
  answer_id uuid not null unique references quiz.answers on delete cascade,
  owner_id uuid not null references quiz.participants on delete cascade,
  queue uuid not null,      -- hvilken kø besvarelsen ligger i (se events.current_queue)
  position int not null,
  phase text not null default 'pending'
    check (phase in ('pending','guessing','locked','revealing','done','skipped')),
  parts text[] not null default '{}',  -- svarfaser i rækkefølge: 'person' og/eller 'music'
  part int not null default 1,
  session_no int not null default 1,
  step int not null default 0,
  facit jsonb,              -- øjebliksbillede, taget når besvarelsen åbnes
  cats text[] not null default '{}',
  steps text[] not null default '{}',
  before text[] not null default '{}',
  accepted jsonb not null default '{}',
  deadline timestamptz,
  remaining_ms int,
  unique (queue, position) deferrable initially deferred
);
create index on quiz.entries (event_id);
create index on quiz.entries (question_id);
create index on quiz.entries (owner_id);

alter table quiz.events
  add foreign key (current_entry) references quiz.entries on delete set null;
create index on quiz.events (current_entry);

-- vals er et gæt for almindelige deltagere og forudsigelser for ejeren af besvarelsen.
-- Ejer: {"person": {"<deltager>": true/false}, "title": <antal>, ...}. Rækken ligner alle andres udefra.
create table quiz.guesses (
  entry_id uuid not null references quiz.entries on delete cascade,
  participant_id uuid not null references quiz.participants on delete cascade,
  vals jsonb not null default '{}',
  confirmed text[] not null default '{}',   -- de svarfaser, deltageren har trykket send i
  updated_at timestamptz not null default now(),
  primary key (entry_id, participant_id)
);
create index on quiz.guesses (participant_id);

-- Primærnøglen gør pointgivning idempotent: samme gæt kan kun give point én gang.
create table quiz.scores (
  entry_id uuid not null references quiz.entries on delete cascade,
  participant_id uuid not null references quiz.participants on delete cascade,
  role text not null check (role in ('guest','owner')),
  category text not null check (category in ('artist','title','album','year','extra','person')),
  points int not null check (points >= 0),
  possible int not null check (possible >= 0),
  primary key (entry_id, participant_id, category)
);
create index on quiz.scores (participant_id);

create table quiz.score_overrides (
  entry_id uuid not null references quiz.entries on delete cascade,
  participant_id uuid not null references quiz.participants on delete cascade,
  category text not null check (category in ('artist','title','album','year','extra','person')),
  points int not null check (points between 0 and 100),
  primary key (entry_id, participant_id, category)
);
create index on quiz.score_overrides (participant_id);

-- RLS uden politikker = ingen adgang, også hvis skemaet ved en fejl bliver eksponeret.
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'quiz' loop
    execute format('alter table quiz.%I enable row level security', t);
    execute format('revoke all on quiz.%I from public', t);
  end loop;
end $$;
