-- Musikopslag gemmes, så den samme sang kun slås op én gang. Skrives kun af serverfunktionen “musik”.
create table quiz.music_cache (key text primary key check (length(key) <= 300), val jsonb not null, created_at timestamptz not null default now());
alter table quiz.music_cache enable row level security;
revoke all on quiz.music_cache from public;

-- Kun en gæst med gyldigt token må slå op.
create function public.music_get(p_token text, p_key text) returns jsonb language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
begin
  perform require_guest(p_token);
  return (select val from music_cache where key = p_key);
end $$;

create function public.music_put(p_key text, p_val jsonb) returns void language sql security definer
set search_path = quiz, extensions, pg_temp as $$
  insert into music_cache (key, val) values (p_key, p_val) on conflict (key) do update set val = excluded.val, created_at = now()
$$;
revoke all on function public.music_get(text, text), public.music_put(text, jsonb) from public, anon, authenticated;
grant execute on function public.music_get(text, text) to service_role;
grant execute on function public.music_put(text, jsonb) to service_role;
