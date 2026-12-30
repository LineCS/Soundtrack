# Spotify og musik

**Appen bruger ikke Spotifys API.** [Spotifys udviklerpolitik](https://developer.spotify.com/policy) (afsnit III.2, læst 30. december 2026) siger: “Do not create a game, including trivia quizzes.” Derfor er der ingen udviklerapp, login eller hemmelige nøgler.

I stedet:

- **DJ-siden** viser nummeret og åbner det i Spotify-appen, enten via gæstens eget link eller en søgning. Personen trykker selv på play. DJ’en ser aldrig, hvem der har valgt nummeret, men kender facit på musikken og bør ikke gætte på den.
- **Sangopslag** sker i den åbne database [MusicBrainz](https://musicbrainz.org), og covers kommer fra Cover Art Archive. Svarer de ikke, er gæstens egne ord nok.
- **Fallback:** quizzen kan spilles uden Spotify, sangopslag og covers. Musik kan komme fra hvad som helst.

Apples korte lydklip bruges ikke, fordi [vilkårene](https://performance-partners.apple.com/search-api) kun tillader dem som salgsfremme.
