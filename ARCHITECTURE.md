# Arkitektur

React, TypeScript og Vite på GitHub Pages. Al logik og alle hemmeligheder ligger i Postgres hos Supabase.

```
Gæst / Quizmaster / TV / DJ  ──rpc──►  public.*  (kontrollerer token)  ──►  quiz.*  (tabeller og motor)
              ▲                                                                │
              └────────── Realtime: “noget er ændret” (uden indhold) ◄─────────┘
```

## Valg og begrundelser

- **Ingen tabeladgang fra klienter.** Skemaet `quiz` er ikke eksponeret, og RLS er slået til uden politikker. Alt går gennem funktioner, der selv kontrollerer et hemmeligt token. Supabase’ rådgiver advarer om, at de kan kaldes uden login. Det er meningen; tokenet er adgangskontrollen.
- **Facit sendes først, når det må ses.** Serveren bygger hver visning. Panelet får heller ikke facit, så quizmasteren kan spille med.
- **Realtime er kun en dørklokke.** Klienten henter selv tilstanden og poller som reserve (7 sek. med Realtime, 2,5 sek. uden). Genindlæsning og tabt net kræver derfor ingen særbehandling.
- **Hvert trin har et versionsnummer.** Et dobbelttryk eller to åbne paneler kan ikke springe et trin over.

## Svarfaser og ejerrolle

En besvarelse har faserne `person` og derefter `music`. Kategorien afgør, om begge findes. Alle telefoner skifter samtidig og har samme nedtælling.

Ejeren bruger samme funktion (`guest_save_guess`), samme tabel og samme kvittering som alle andre. Kun indholdet er anderledes. Kun ejerens egen telefon får `mine: true`. Tælleren, listen over manglende svar, TV, DJ og Realtime skelner ikke. Personvalget bruger samme navnegitter; umarkerede navne er et nej, så ejeren ikke røbes af at bruge længere tid.

Begrænsning: den, der ser ned på ejerens skærm, kan læse, at spørgsmålet er et andet.

## Point og normaliseret score

Standard: person 3, titel, kunstner, år og ekstraspørgsmål 2, ét år ved siden af 1. Ejeren får 1 pr. rigtigt forudsagt deltager og 2 pr. rigtigt antal. Alt kan ændres pr. kategori. En deltager uden gyldigt persongæt indgår ikke i ejerens point eller maksimum.

Rå point, maksimum og normaliseret score gemmes og vises særskilt for de to roller. Den samlede score er

```
score = gætteandel + (egne sange spillet / alle sange spillet) × (egen ejerandel − alle ejeres gennemsnit)
```

Det er lettere at få point som ejer end som gætter. Lægges point bare sammen, får den, hvis sange tilfældigt bliver trukket mest, en fordel. Her giver en gennemsnitlig ejerindsats præcis nul, en god løfter, og en dårlig sænker. Uden egne sange er scoren gætteandelen, så man kan vinde uden at have fået sin musik spillet.

*Menneskekender* bruger samme formel på persondelen. *Musikekspert* er ren gætteandel på musikken. Uafgjort giver delte pladser.

## Blandet pulje og sessioner

`quiz.plan_queue` vælger hele tiden den besvarelse, der koster mindst: samme person to gange i træk undgås, personer og kategorier fordeles, og lidt tilfældighed skjuler, hvem der mangler. Sene svar blandes ind i det uspillede.

En **session** er en del af aftenen med sin egen vinder. *Afslut session* kårer den, og den næste besvarelse starter en ny. En afbrudt besvarelse flytter med. Aftenens stilling dækker alle sessioner.
