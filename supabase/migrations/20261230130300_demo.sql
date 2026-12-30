-- Demotilstand: 12 fiktive gæster med hver 3-9 besvarelser (65 i alt) i et særskilt arrangement (is_demo = true).

create function quiz.demo_data() returns table (guest text, q int, artist text, title text, album text, year int, anecdote text)
language sql immutable set search_path = quiz, extensions, pg_temp as $$ values
('Asta',1,'ABBA','Dancing Queen','Arrival',1976,'Jeg fik den af min moster, som fortrød, da jeg spillede den 40 gange på én weekend.'),
('Asta',2,'Whitney Houston','I Wanna Dance with Somebody (Who Loves Me)','Whitney',1987,'Hårbørste som mikrofon, låst dør og en meget tålmodig storebror.'),
('Asta',3,'Aqua','Barbie Girl','Aquarium',1997,'Jeg kan begge stemmer. Også når ingen har spurgt.'),
('Asta',13,'Leonard Cohen','Hallelujah','Various Positions',1984,'En kirke, en guitar og en forsamling, der pludselig havde allergi i øjnene.'),
('Asta',15,'Katrina & The Waves','Walking on Sunshine','Walking on Sunshine',1985,'Jeg har købt gode sko og har store planer.'),
('Birger',1,'The Beatles','Come Together','Abbey Road',1969,'Købt brugt for lommepenge. Ridsen i nummer to kan jeg stadig synge med på.'),
('Birger',2,'Pink Floyd','Another Brick in the Wall, Part 2','The Wall',1979,'Vi sang den højt på skolens trappe. Inspektøren var ikke imponeret.'),
('Birger',12,'Bruce Springsteen','The River','The River',1980,'Regnen stod ned, og ingen gik hjem.'),
('Camille',1,'Spice Girls','Wannabe','Spice',1996,'Hele klassen delte roller. Jeg blev sat til at være hende, ingen ville være.'),
('Camille',2,'Britney Spears','...Baby One More Time','...Baby One More Time',1999,'Koreografien sidder der endnu. Knæene er uenige.'),
('Camille',3,'Nickelback','How You Remind Me','Silver Side Up',2001,'Jeg skruer ned ved lyskryds.'),
('Camille',12,'Coldplay','Yellow','Parachutes',2000,'Tusind mobiltelefoner i luften og en fremmed, der holdt min øl.'),
('Camille',15,'Lizzo','About Damn Time','Special',2022,'Titlen siger det hele.'),
('Ditlev',1,'Michael Jackson','Billie Jean','Thriller',1982,'Moonwalk på strømpesokker sluttede ved radiatoren.'),
('Ditlev',2,'Depeche Mode','Enjoy the Silence','Violator',1990,'Sort tøj, sort hår og en mor, der spurgte, om nogen var død.'),
('Ditlev',3,'Toto','Africa','Toto IV',1982,'Jeg har holdt en tale om broen i den sang. Til et møde.'),
('Ditlev',14,'U2','Where the Streets Have No Name','The Joshua Tree',1987,'Lyset gik op, og jeg glemte, hvor jeg havde parkeret.'),
('Ditlev',15,'Daft Punk','Get Lucky','Random Access Memories',2013,'I år skal jeg danse før klokken 23.'),
('Ellinor',2,'Fleetwood Mac','Go Your Own Way','Rumours',1977,'Vi kørte til havet i en lånt bil uden bagsæde.'),
('Ellinor',3,'Boney M.','Rasputin','Nightflight to Venus',1978,'Jeg kender flere historiske detaljer herfra end fra skolen.'),
('Ellinor',9,'Edith Piaf','Non, je ne regrette rien','Non, je ne regrette rien',1960,'En gademusikant, et glas vin og et tog, jeg med vilje ikke nåede.'),
('Ellinor',15,'Nina Simone','Feeling Good','I Put a Spell on You',1965,'Kolde bade hver morgen. Vi får se.'),
('Frode',1,'AC/DC','Back in Black','Back in Black',1980,'Købt i protest mod blokfløjteundervisning.'),
('Frode',2,'Metallica','Enter Sandman','Metallica',1991,'Jeg havde langt hår. Der findes ét billede, og det er i sikkerhed.'),
('Frode',3,'Céline Dion','My Heart Will Go On','Let''s Talk About Love',1997,'Det var støv. Der var meget støv i biografen.'),
('Frode',10,'Queen','Bohemian Rhapsody','A Night at the Opera',1975,'Et helt festtelt sang alle stemmerne. Ingen af dem rigtigt.'),
('Frode',15,'Survivor','Eye of the Tiger','Eye of the Tiger',1982,'Jeg har meldt mig til et motionsløb i et svagt øjeblik.'),
('Gry',1,'Alanis Morissette','Ironic','Jagged Little Pill',1995,'Jeg slog ordet op bagefter og har diskuteret det lige siden.'),
('Gry',2,'Nirvana','Smells Like Teen Spirit','Nevermind',1991,'Ternet skjorte bundet om livet, uanset vejret.'),
('Gry',3,'Backstreet Boys','I Want It That Way','Millennium',1999,'Ingen ved, hvad teksten betyder. Jeg synger den med fuld overbevisning.'),
('Gry',14,'Björk','Jóga','Homogenic',1997,'Udsigten var så vild, at alle i bussen holdt op med at tale.'),
('Holger',1,'Kim Larsen','Midt om natten','Midt om natten',1983,'Min far lånte den og leverede den aldrig tilbage.'),
('Holger',2,'TV-2','Bag duggede ruder','Nærmest lykkelig',1988,'En gammel bil, en forbudt cigaret og en pige med paraply.'),
('Holger',3,'Rick Astley','Never Gonna Give You Up','Whenever You Need Somebody',1987,'Jeg er blevet narret af den så mange gange, at jeg er begyndt at kunne lide den.'),
('Holger',12,'Gasolin''','Langebro','Gasolin''',1971,'Vi stod faktisk på broen. Klokken var fire, og det blæste.'),
('Holger',15,'The Rolling Stones','Start Me Up','Tattoo You',1981,'Mit knæ er nyt, og det skal bruges.'),
('Ingrid',1,'Madonna','Like a Prayer','Like a Prayer',1989,'Coveret duftede af patchouli i flere år.'),
('Ingrid',2,'The Cure','Friday I''m in Love','Wish',1992,'Jeg skrev teksten på mit penalhus og var forelsket alle ugens dage.'),
('Ingrid',3,'Modern Talking','You''re My Heart, You''re My Soul','The 1st Album',1985,'Rengøring kræver særlige midler.'),
('Ingrid',12,'David Bowie','Heroes','"Heroes"',1977,'Den blev spillet lige efter, at jeg sagde mit livs vigtigste ja.'),
('Ingrid',15,'Beyoncé','Break My Soul','Renaissance',2022,'Jeg har sagt nej til tre udvalg.'),
('Jeppe',1,'Oasis','Wonderwall','(What''s the Story) Morning Glory?',1995,'Jeg lærte tre akkorder og ødelagde mange fester.'),
('Jeppe',2,'Daft Punk','One More Time','Discovery',2000,'Kælderrum, røgmaskine og en nabo med lagen om hovedet.'),
('Jeppe',3,'Carly Rae Jepsen','Call Me Maybe','Kiss',2012,'Min ringetone i et halvt år. Jeg gav børnene skylden.'),
('Jeppe',12,'Sigur Rós','Hoppípolla','Takk...',2005,'Solen stod op over en mark fuld af mudrede gummistøvler.'),
('Jeppe',15,'Pharrell Williams','Happy','G I R L',2013,'Målet er at grine højt mindst én gang om dagen.'),
('Kamma',1,'Tracy Chapman','Fast Car','Tracy Chapman',1988,'Den fulgte med en brugt pladespiller og har aldrig forladt den.'),
('Kamma',2,'Eurythmics','Sweet Dreams (Are Made of This)','Sweet Dreams (Are Made of This)',1983,'Jeg klippede håret kort samme aften. Med køkkensaksen.'),
('Kamma',3,'Dolly Parton','9 to 5','9 to 5 and Odd Jobs',1980,'Den spiller hver gang jeg åbner min mailboks.'),
('Kamma',14,'Prince','Purple Rain','Purple Rain',1984,'Der var stille i tre sekunder, før hele salen brølede.'),
('Kamma',15,'Gloria Gaynor','I Will Survive','Love Tracks',1978,'Jeg har overlevet et køkkenprojekt. Alt er muligt.'),
('Laurits',1,'Dire Straits','Money for Nothing','Brothers in Arms',1985,'Min første cd. Jeg havde endnu ikke en cd-afspiller.'),
('Laurits',3,'Vengaboys','Boom, Boom, Boom, Boom!!','The Party Album!',1998,'Den ligger på en playliste, der hedder "Skat 2019".'),
('Laurits',13,'Louis Armstrong','What a Wonderful World','What a Wonderful World',1967,'Min mormor dansede med mig i køkkenet. Suppen brændte på.'),
('Asta',4,'Sade','Smooth Operator','Diamond Life',1984,'Virkede én gang. Vi er gift nu.'),
('Asta',7,'Earth, Wind & Fire','September','The Best of Earth, Wind & Fire, Vol. 1',1978,'Albuerne får deres eget liv. Stå ikke for tæt på.'),
('Asta',11,'Nancy Sinatra','These Boots Are Made for Walkin''','Boots',1966,'Jeg smiler venligt. Det betyder ikke, at vi er enige.'),
('Camille',5,'Joe Cocker','You Can Leave Your Hat On','Cocker',1986,'Hatten er det eneste, jeg har øvet mig på.'),
('Camille',6,'Adele','Someone Like You','21',2011,'Tre uger, en dyne og en meget tålmodig bofælle.'),
('Frode',7,'Donna Summer','Hot Stuff','Bad Girls',1979,'Skjorten ryger op i panden. Sådan er det bare.'),
('Ingrid',8,'Radiohead','Creep','Pablo Honey',1992,'Jeg vinkede tilbage. Hilsenen var til ham bag mig.'),
('Jeppe',4,'Marvin Gaye','Let''s Get It On','Let''s Get It On',1973,'Pladen sprang. Det gjorde stemningen også.'),
('Jeppe',5,'Tom Jones','Sex Bomb','Reload',1999,'Showet varer fire minutter. Skoene tager de tre.'),
('Jeppe',6,'Sinéad O''Connor','Nothing Compares 2 U','I Do Not Want What I Haven''t Got',1990,'Naboen kom til sidst op med suppe.'),
('Jeppe',10,'Tina Turner','The Best','Foreign Affair',1989,'Røg, trappe, læderjakke. Og så glemmer jeg teksten.')
$$;

create function quiz.fill_demo(p_event uuid) returns void language plpgsql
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
    from demo_data() d join questions q on q.event_id = p_event and q.position = d.q
    join participants p on p.event_id = p_event and p.name = d.guest;
end $$;

-- Simulerer gæt fra de fiktive gæster. p_share er andelen, der når at svare.
create function quiz.demo_guesses(p_entry uuid, p_share numeric) returns void language plpgsql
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
      continue when (c = 'person') <> (pt = 'person');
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

create function public.admin_create_demo(p_session text) returns uuid language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
declare e uuid;
begin
  perform require_admin(p_session);
  perform pg_advisory_xact_lock(727001);
  select id into e from events where is_demo limit 1;
  if e is null then e := new_event('Demo: Prøvefesten', 'Fiktive gæster, rigtig musik', current_date, 12, true); perform fill_demo(e); end if;
  return e;
end $$;

create function public.admin_demo_guess(p_session text, p_event uuid) returns void language plpgsql security definer
set search_path = quiz, extensions, pg_temp as $$
declare ev events;
begin
  perform require_admin(p_session);
  select * into ev from events where id = p_event for update;
  if not ev.is_demo or ev.screen <> 'entry' then raise exception 'BAD_ACTION'; end if;
  perform demo_guesses(ev.current_entry, 0.6);
  perform notify(p_event, 'guess');
end $$;

-- Standardarrangementet
select quiz.new_event('Nytår 2026/2027', 'Soundtracket til vores liv', '2026-12-31', 12, false);
update quiz.events set headline = 'Musikalske bekendelser', welcome =
'Alle har et musikalsk soundtrack. Nogle dele af det er vi stolte af. Andre dele ville vi måske helst holde for os selv.

I aften skal vi lære hinanden lidt bedre at kende gennem musik, minder, hemmeligheder og mere eller mindre flatterende bekendelser.

Vælg de kategorier, du har lyst til at besvare. Gerne mindst fem, men du må meget gerne besvare flere.

Dine svar bliver præsenteret anonymt i løbet af aftenen, og de andre skal forsøge at gætte både musikken og personen bag.

**Vælg ikke nødvendigvis den bedste sang. Vælg den, der fortæller den bedste historie.**

Du bestemmer selv, hvor meget du vil afsløre. Men husk, at de mest overraskende, ærlige og selvironiske svar ofte er de sjoveste.

God fornøjelse og godt nytår! 🥂'
where name = 'Nytår 2026/2027';

-- Rettigheder: kun funktionerne i public må kaldes, og kun de navngivne her.
revoke all on all functions in schema quiz from public;
do $$ declare f record; begin
  for f in select p.oid::regprocedure::text sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef and p.proname ~ '^(guest|admin|display|dj)_' loop
    execute format('revoke all on function %s from public', f.sig);
    execute format('grant execute on function %s to anon, authenticated', f.sig);
  end loop;
end $$;
