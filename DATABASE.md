# Database

Supabase-projekt i Stockholm (eu-north-1). Migrationerne ligger i `supabase/migrations` og køres i rækkefølge.

| Tabel (skema `quiz`) | Indhold |
|---|---|
| `events` | Arrangement, tekster, skærm, sessionsnummer, `flow_version`, tokens til TV og DJ |
| `questions` | Kategorier. `config` (jsonb): felter, hvad der gættes, point, rækkefølge, ekstraspørgsmål |
| `participants` | Navn og hash af telefonens token. Ingen e-mail, telefonnummer eller andet |
| `answers` | Gæstens sang og anekdote pr. kategori |
| `entries` | Besvarelser i køen: fase, svarfase, afsløringstrin, session og øjebliksbillede af facit |
| `guesses` | Gæt. For ejeren: forudsigelser. `confirmed` er de svarfaser, der er sendt |
| `scores` | Point og maksimum pr. rolle (`guest`/`owner`) og felt |
| `score_overrides` | Quizmasterens rettelser |
| `admin_account`, `admin_sessions`, `login_failures` | Login (bcrypt, spærring efter 10 forkerte forsøg på 10 minutter) |

`quiz.score_entry` sletter og genberegner én besvarelse i samme transaktion under rækkelås og kan køres igen med samme resultat. Den køres ved lukning, når et svar godkendes, når point rettes, og når en kategoris pointregler ændres.

At skrive et svar tager en delt lås på arrangementet, og at lukke tager en eksklusiv. Ejer og gættere lukkes derfor i samme øjeblik.

**Oprydning:** Opsætning → *Slet alle gæster og svar* eller *Slet arrangementet*. Eksport ligger under Resultater. Supabase-projektet koster ca. 10 USD om måneden, indtil det slettes eller sættes på pause.
