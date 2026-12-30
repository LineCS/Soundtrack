-- Når tiden er gået, går quizzen selv fra personen til musikken, og derefter lukkes der for svar.
-- Facit og næste sang venter stadig på quizmasteren.
--
-- Alle skærme må melde, at tiden er gået, for det er serverens ur, der afgør det. Kaldet låser arrangementet og
-- ser efter igen, så mange kald på én gang, en genindlæsning eller et tryk i samme øjeblik kun giver ét trin:
-- Efter trinnet er fristen ny eller væk, og et tryk med det gamle versionsnummer bliver afvist af admin_flow.
-- De to sekunder er den tid, guest_save_guess stadig tager imod valg, der ikke er sendt.
create function public.time_up(p_event uuid) returns boolean language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
declare ev events; e entries;
begin
  -- Billigt nej uden lås til dem, der kommer for tidligt eller for sent
  if not exists (select 1 from events v join entries x on x.id = v.current_entry
    where v.id = p_event and not v.paused and v.screen = 'entry' and x.phase = 'guessing'
      and x.deadline is not null and now() >= x.deadline + interval '2 seconds') then return false; end if;
  select * into ev from events where id = p_event for update;
  select * into e from entries where id = ev.current_entry for update;
  if e.id is null or ev.paused or ev.screen <> 'entry' or e.phase <> 'guessing' or e.deadline is null
     or clock_timestamp() < e.deadline + interval '2 seconds' then return false; end if;
  if ev.is_demo then perform demo_guesses(e.id, 0.93); end if;
  if e.part < cardinality(e.parts) then
    update entries set part = part + 1, remaining_ms = null,
      deadline = (select clock_timestamp() + make_interval(secs => nullif(config ->> 'time_limit', '')::int) from questions where id = e.question_id)
      where id = e.id;
  else
    update entries set phase = 'locked', deadline = null, remaining_ms = null where id = e.id;
    perform score_entry(e.id);
  end if;
  update events set flow_version = flow_version + 1 where id = ev.id;
  perform notify(ev.id, 'flow');
  return true;
end $$;
revoke all on function public.time_up(uuid) from public;
grant execute on function public.time_up(uuid) to anon, authenticated;
notify pgrst, 'reload schema';
