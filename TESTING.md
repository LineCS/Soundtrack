# Test

| Kørsel | Indhold | Resultat 30. dec. 2026 |
|---|---|---|
| `npm run lint`, `npm run typecheck`, `npm run build` | Kode og build | Bestået |
| `npm test` | Den store knap, CSV, musikopslag | 6 af 6 |
| `npm run test:db` | Motor, adgang, hemmeligt facit, point, ejerrolle, retfærdighed, sessioner, demo | 60 af 60 |
| `npm run test:e2e`, lokal database | 12 telefoner, panel, TV og DJ i Chromium | 23 kontroller |
| Samme, mod den rigtige Supabase-database | Som ovenfor, med det færdige build | 22 kontroller (én afhænger af, hvem der er ejer) |
| Realtime mod Supabase | Besked nåede en anden browser på ca. 0,3 sek. | Bestået |

**Ejerrollen** er dækket af: rigtige positive og negative forudsigelser, forkerte og ugyldige forudsigelser, deltagere uden gæt, musikforudsigelser, 20 samtidige skrivninger under lukning, fortrolighed i hver fase for alle andre visninger, ulige antal egne sange, sessions- og aftenvinder.

**Retfærdighed.** En simulering af 3.000 aftener med 12 gæster og 30 sange viste ingen sammenhæng mellem antal egne sange og score (korrelation 0,00). Lagde man bare pointene sammen, var den 0,37.

## Skal prøves i hånden

- [ ] En iPhone (Safari) og en Android på festens wi-fi
- [ ] Det rigtige TV i fuld skærm, læst fra sofaen
- [ ] Musik fra Mac’en: en demosang starter af sig selv, stopper ved pause og skifter ved næste besvarelse
- [ ] Gæst på iPhone og Android finder en sang med “Find sangen”
- [ ] Sangopslag fra en almindelig telefon
- [ ] En runde af demoen som både gæst og quizmaster

## End-to-end

```bash
bash tests/local-db.sh && npx vite --port 5173 &
CHROME=/sti/til/chrome npm run test:e2e
```
