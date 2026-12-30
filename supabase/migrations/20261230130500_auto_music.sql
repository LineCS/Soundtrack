-- Automatisk afspilning: demoens sange får Spotify-links, og panelet kan se, om noget mangler et link.
create function quiz.demo_links() returns table (artist text, title text, id text)
language sql immutable set search_path = quiz, extensions, pg_temp as $$ values
('ABBA','Dancing Queen','4vSuothg7NLVAeKNY3oSw4'),
('AC/DC','Back in Black','08mG3Y1vljYA6bvDt4Wqkj'),
('Adele','Someone Like You','1zwMYTA5nlNjZxYrvBB2pV'),
('Alanis Morissette','Ironic','4oGTdOClZUxcM2H3UmXlwL'),
('Aqua','Barbie Girl','6qPWmXOXPnVB5lxH7EScHB'),
('Backstreet Boys','I Want It That Way','2KMwtsWwL5QDtSpm814tju'),
('Beyoncé','Break My Soul','5pyoxDZ1PX0KxBxiRVxA4U'),
('Björk','Jóga','3nschTSboTkjPwgdbrRLyf'),
('Boney M.','Rasputin','5jkFvD4UJrmdoezzT1FRoP'),
('Britney Spears','...Baby One More Time','52SrRaRC2SlJ2dno1flkg2'),
('Bruce Springsteen','The River','7HrzErXq3TsKOY1gmdIShB'),
('Carly Rae Jepsen','Call Me Maybe','0m6Xc4rxUdmEvBkVaAMrnp'),
('Coldplay','Yellow','68JhBRFS4O6ebCQ3S3ukp1'),
('Céline Dion','My Heart Will Go On','6e7N7cQ8MuPtu3FweRQYJz'),
('Daft Punk','One More Time','5F0fiSkDxZL5V3SlnTNhKh'),
('David Bowie','Heroes','0MUMW48zAg8AJlyA7tu2Vo'),
('Depeche Mode','Enjoy the Silence','1JekRMGQ8iN4G1AAdh0SBa'),
('Dire Straits','Money for Nothing','4yqtwO7MQIIXqoiRBPHAgR'),
('Dolly Parton','9 to 5','7sCmYfL2KJM7C5hzNSYjIY'),
('Donna Summer','Hot Stuff','3a1Y3KQlBpgwHfvk7psrEH'),
('Earth, Wind & Fire','September','2grjqo0Frpf2okIBiifQKs'),
('Edith Piaf','Non, je ne regrette rien','0r2vURzba448TdW853JVpS'),
('Eurythmics','Sweet Dreams (Are Made of This)','3G2rTy1liW1XG479MhMPXe'),
('Fleetwood Mac','Go Your Own Way','15rjQH7nTcTomKwfVMd4xl'),
('Gasolin''','Langebro','0RzhNfAvAjWGVpjGqPQ9yF'),
('Gloria Gaynor','I Will Survive','6g0cpYD7gmMHKrqYhPZ6Qq'),
('Joe Cocker','You Can Leave Your Hat On','1x9iOd3K1JC6tdjGZJpFgZ'),
('Katrina & The Waves','Walking on Sunshine','1ZIjioMbsEXmlEK071kuuZ'),
('Kim Larsen','Midt om natten','6FvyN8jVNDNsOREm5VDlex'),
('Leonard Cohen','Hallelujah','5Uzb4oZJFmKgujwB7OPRZl'),
('Lizzo','About Damn Time','1PckUlxKqWQs3RlWXVBLw3'),
('Louis Armstrong','What a Wonderful World','3RpEbZ4Kn9BuMUcGP7uMZc'),
('Madonna','Like a Prayer','0apQVuKL33S64ivuHUQrQ3'),
('Marvin Gaye','Let''s Get It On','5yr8pi3uCjTYOnTqstBBdm'),
('Metallica','Enter Sandman','3a4mYcIroIRbBJOOb8yseK'),
('Michael Jackson','Billie Jean','6vR5u5b8JeRESx5nZaIWx6'),
('Modern Talking','You''re My Heart, You''re My Soul','0Zn63G0XTiqXwr1KSmARWz'),
('Nancy Sinatra','These Boots Are Made for Walkin''','2PneNdtypG6XcgmWmGd9FI'),
('Nickelback','How You Remind Me','0vur7myNcfUymUt6mHhNZe'),
('Nina Simone','Feeling Good','12LXz2HixipVtmGYJegsUB'),
('Nirvana','Smells Like Teen Spirit','75aLTVBSGIquqzQ6AkmK3Q'),
('Oasis','Wonderwall','0A6sqSxlqml1wjQLjuM4BH'),
('Pharrell Williams','Happy','1j8tiOfpmZgrIfAyzFjWhg'),
('Pink Floyd','Another Brick in the Wall, Part 2','09BINxFxiDeywjfC39nRFi'),
('Prince','Purple Rain','54X78diSLoUDI3joC2bjMz'),
('Queen','Bohemian Rhapsody','3z8h0TU7ReDPLIbEnYhWZb'),
('Radiohead','Creep','70LcF31zb1H0PyJoS1Sx1r'),
('Rick Astley','Never Gonna Give You Up','6bnZlZvEmocCLdp0622Idi'),
('Sade','Smooth Operator','7pLuEMFougkSHXrPBtNxTR'),
('Sigur Rós','Hoppípolla','0yQPpUq5BJyqah5m2Q5Stt'),
('Sinéad O''Connor','Nothing Compares 2 U','5GHY1DFWKz3Prg2V0Iodqo'),
('Spice Girls','Wannabe','6kvOKYaUPPor2O53DqRFLi'),
('Survivor','Eye of the Tiger','28P5HAF0Kll9Xd9dX4qw7A'),
('TV-2','Bag duggede ruder','0q8ZPnbhkO9j93rN5cEWSR'),
('The Beatles','Come Together','2EqlS6tkEnglzr7tkKAAYD'),
('The Cure','Friday I''m in Love','263aNAQCeFSWipk896byo6'),
('The Rolling Stones','Start Me Up','0INM0SfWqrD33nTDGA5Mts'),
('Tina Turner','The Best','4OeFQtRyT7vsLnRTv7t8YT'),
('Toto','Africa','4POsy1rEON6leL8oUPNL35'),
('Tracy Chapman','Fast Car','2M9ro2krNb7nr7HSprkEgo'),
('U2','Where the Streets Have No Name','2TlXPShOrPn4K51fP0Fykd'),
('Whitney Houston','I Wanna Dance with Somebody (Who Loves Me)','2tUBqZG2AbRi7Q0BIrVrEj')
$$;

create or replace function quiz.fill_demo(p_event uuid) returns void language plpgsql
set search_path = quiz, extensions, pg_temp as $$
begin
  if not (select is_demo from events where id = p_event) then raise exception 'NOT_DEMO'; end if;
  delete from participants where event_id = p_event;
  delete from questions where event_id = p_event;
  perform seed_questions(p_event);
  insert into participants (event_id, name, name_key, token_hash, submitted_at, is_fake)
    select p_event, guest, lower(guest), hash(random_token()), now(), true from (select distinct guest from demo_data()) g;
  insert into answers (event_id, question_id, participant_id, vals)
    select p_event, q.id, p.id, jsonb_build_object('artist', d.artist, 'title', d.title, 'album', d.album, 'year', d.year, 'anecdote', d.anecdote)
      || case when d.q = 1 then jsonb_build_object('own_year', d.year + 1) else '{}' end
      || coalesce((select jsonb_build_object('link', 'https://open.spotify.com/track/' || l.id) from demo_links() l where l.artist = d.artist and l.title = d.title), '{}')
    from demo_data() d join questions q on q.event_id = p_event and q.position = d.q
    join participants p on p.event_id = p_event and p.name = d.guest;
end $$;

update quiz.answers a set vals = a.vals || jsonb_build_object('link', 'https://open.spotify.com/track/' || l.id)
from quiz.events e, quiz.demo_links() l
where e.id = a.event_id and e.is_demo and l.artist = a.vals ->> 'artist' and l.title = a.vals ->> 'title' and not a.vals ? 'link';

-- Afslører ikke hvilke sange, der mangler et link, for quizmasteren gætter også med.
create function public.admin_music_check(p_session text, p_event uuid) returns jsonb language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
begin
  perform require_admin(p_session);
  return jsonb_build_object(
    'missing', (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'n', x.n) order by x.name), '[]') from (
      select p.name, count(*) n from answers a join participants p on p.id = a.participant_id join questions q on q.id = a.question_id
      left join entries e on e.answer_id = a.id
      where a.event_id = p_event and q.active and q.deleted_at is null and eligible(q.config, a.vals) and coalesce(e.phase, 'pending') = 'pending'
        and coalesce(a.vals ->> 'link', '') !~ '/track/[A-Za-z0-9]{22}' group by p.name) x),
    'now', (select coalesce(e.facit ->> 'link', a.vals ->> 'link', '') ~ '/track/[A-Za-z0-9]{22}'
      from events ev join entries e on e.id = ev.current_entry left join answers a on a.id = e.answer_id where ev.id = p_event and ev.screen = 'entry'));
end $$;
revoke all on function public.admin_music_check(text, uuid) from public;
grant execute on function public.admin_music_check(text, uuid) to anon, authenticated;
