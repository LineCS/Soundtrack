# Spotify og musik

**Appen bruger ikke Spotifys API.** [Spotifys udviklerpolitik](https://developer.spotify.com/policy) (afsnit III.2, læst 30. december 2026) siger: “Do not create a game, including trivia quizzes.” Derfor er der ingen udviklerapp, login eller hemmelige nøgler.

I stedet:

- **Musik fra Mac’en:** `public/mac.js` kører i Terminal på quizmasterens egen Mac og bruger Spotify-programmets indbyggede AppleScript-styring. Den spørger `dj_state` hvert sekund, spiller den aktuelle sang og skriver aldrig titlen. [Spotify henter selv sit vindue frem](https://community.spotify.com/t5/Desktop-Mac/Bug-report-AppleScript-amp-quot-play-track-amp-quot-command/td-p/6938676) ved hver ny sang, så scriptet dækker skærmen et par sekunder, skjuler Spotify og henter TV-visningen tilbage. Den bruger ikke Spotifys udviklerplatform, men er en gråzone i forhold til reglen ovenfor. Quizmasteren valgte den 30. december 2026.
- **DJ-siden** er reserve. Den viser nummeret og åbner det i Spotify. DJ’en ser aldrig, hvem der har valgt nummeret, men kender facit på musikken.
- **Sangopslag** sker i serverfunktionen `supabase/functions/musik` via [ListenBrainz](https://listenbrainz.org) og [MusicBrainz](https://musicbrainz.org), som er åbne data. Den finder sang, album, oprindeligt årstal, cover og Spotify-link og gemmer svaret i `quiz.music_cache`. Svarer den ikke, spørger telefonen MusicBrainz direkte, og ellers skriver gæsten selv.
- **Fallback:** quizzen kan spilles uden Spotify, sangopslag og covers. Musik kan komme fra hvad som helst.

Apples korte lydklip bruges ikke, fordi [vilkårene](https://performance-partners.apple.com/search-api) kun tillader dem som salgsfremme.
