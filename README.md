# Musikalske bekendelser

**Soundtracket til vores liv.** En festquiz, hvor gæsterne på forhånd vælger sange til kategorier som “Guilty pleasure” og “Exit med stil”. Bagefter gætter alle på både musikken og personen bag.

- **Gæst (mobil):** <https://linecs.github.io/Soundtrack/> med kode eller QR
- **Quizmaster:** <https://linecs.github.io/Soundtrack/#/admin>
- **TV og DJ:** hemmelige links, som ligger under *Opsætning* i kontrolpanelet

## Sådan forløber en besvarelse

1. TV’et viser kategori og anekdote, og Mac’en begynder selv at spille sangen i Spotify (*Opsætning → Musik fra din Mac*).
2. **Personen.** Alle gætter, hvem der har valgt sangen. Den, der selv har valgt den, forudsiger i stedet, hvem der gennemskuer det. Skærmen ligner de andres.
3. **Musikken.** Alle gætter titel, kunstner og år. Ejeren forudsiger, hvor mange der rammer.
4. Quizmasteren lukker for svar og afslører ét trin ad gangen.
5. Ejerens forudsigelser kan vises mod de faktiske gæt, eller man går direkte videre.

Panelet skriver ved hvert trin, hvad man skal gøre nu. Quizmasteren kan nå hele vejen med den store gyldne knap nederst og kan selv gætte med, for facit vises ikke i panelet.

## Første gang

1. Åbn kontrolpanelet, og indtast engangskoden. Vælg din egen adgangskode.
2. Prøv **demoen** først. Bliv selv gæst i den med koden: dine egne svar kommer først, så du kan prøve ejerrollen.
3. Send gæstelinket ud. Svar gemmes løbende.
4. På aftenen: tilslut TV’et som udvidet skærm, og dobbeltklik på arrangementets “Start musik”-fil. Den lægger TV-visningen på TV’et (`public/tv.js`), åbner kontrolpanelet og spiller sangene. Den laves ud fra `scripts/start-musik.sh` ved at indsætte navn og DJ-nøgle og må ikke i git. Spotify-programmet skal være installeret. DJ-siden er kun reserve.
5. Quizmasteren logger ind i panelet på sin egen telefon og åbner gæstesiden i samme browser. Så ligger den gule knap øverst, mens man selv gætter med. Er man logget ind i samme browser, har TV-visningen også en gul knap, og mellemrum eller højre pil gør det samme.

Glemt adgangskode: kør i Supabase’ SQL-editor
`update quiz.admin_account set password_hash = null, setup_code_hash = quiz.hash('en-ny-lang-kode') where id;`

## Udvikling

```bash
npm ci
bash tests/local-db.sh        # kræver Docker
npm run dev                   # bruger den lokale database
npm run lint && npm run typecheck && npm test && npm run test:db
```

Push til `main` tester og udgiver automatisk til GitHub Pages (Settings → Pages → Source: **GitHub Actions**).

Mere: [ARCHITECTURE](ARCHITECTURE.md) · [DATABASE](DATABASE.md) · [SPOTIFY](SPOTIFY.md) · [TESTING](TESTING.md) · [STATUS](STATUS.md)
