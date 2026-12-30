# Status, 30. december 2026

**Klar:** gæst, quizmaster, TV og DJ; 15 kategorier; blandet pulje; ejerrolle med to svarfaser; sammenligning på TV; sessioner; kåring; demo; eksport, nulstilling og sletning. Databasen er i drift.

**Ikke efterprøvet:** rigtige telefoner, iOS Safari, det rigtige TV og `mac.js` mod et rigtigt Spotify-program (logikken har egne tests). I en prøve med 65 kendte sange og ti samtidige opslag fandt opslaget Spotify-link til 62, og årstallet lå højst ét år fra det forventede for 58. Gæsten ser årstallet og kan rette det.

## Beslutninger

- Ingen Spotify-integration, se [SPOTIFY.md](SPOTIFY.md).
- Personen gættes før musikken. Er året ukendt for en sang, springes det spørgsmål over.
- Umarkerede navne i ejerens liste er et nej. Svarer ejeren slet ikke, giver det nul point.
- Musikekspert kåres kun på egne gæt. Ejerens musikforudsigelser tæller i den samlede score.
- Ingen kategori har et ekstraspørgsmål fra start. Det slås til under Kategorier.
- I demoen kommer rigtige deltageres egne sange først, så ejerrollen kan prøves med det samme.
- Kommer en gæst sent, tæller de allerede spillede sange som mulige point.
