// Tager billeder af alle TV-scener i 16:9 med opdigtede data og tjekker, at intet bliver klippet.
// Brug: CHROME=... BASE=http://127.0.0.1:5173/ OUT=/tmp/skaerme/efter node tests/e2e/tv-billeder.mjs
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
const BASE = process.env.BASE, OUT = process.env.OUT; mkdirSync(OUT, { recursive: true })
const NAMES = ['Anna', 'Bo', 'Clara', 'David', 'Eva', 'Finn', 'Gitte', 'Hans', 'Ida', 'Jens', 'Karen', 'Lars-Christian']
const cover = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#a33"/><circle cx="5" cy="5" r="3" fill="#fc6"/></svg>')
const row = (name, i) => ({ id: name, name, rank: i + 1, music_rank: 1, person_rank: 1, total: 40 - i * 3, total_max: 70, music: 22 - i, music_max: 40, person: 12 - i, person_max: 24, owner: 6, owner_max: 12, owned: 2, guest: 1, guest_max: 1, guest_score: 1, owner_score: 1, score: 0.62 - i * 0.043, music_score: 0, person_score: 0 })
const rows = NAMES.map(row)
const ev = (o) => ({ id: 'e', code: 'ABC234', name: 'Fest', headline: 'Musikalske bekendelser', subtitle: 'Soundtracket til vores liv', date: null, is_demo: false, status: 'live', paused: false, submissions_open: true, screen: 'entry', finale_step: 0, version: 1, ranking: 'percent', compare: false, session_no: 1, mode: 'pool', min_answers: 0, min_required: false, recommended_answers: 5, music_status: 'playing', now: new Date().toISOString(), ...o })
const q = { id: 'e', kind: 'pool', title: 'Puljen', prompt: '', total: 48, played: 3, skipped: 0, remaining: 45, people: 12, categories: 15 }
const cat = (title, prompt, icon) => ({ title, prompt, icon, points: {}, year_tolerance: 1, anecdote_label: '', own_year_label: 'Cirka hvilket år fik du den?', extra_guess: 'Hvad svarede personen?' })
const love = cat('Den der slap væk', 'Hvilken sang minder dig om en gammel forelskelse, du aldrig helt har glemt?', '❤️')
const dance = cat('Når hæmningerne forsvinder', 'Hvilket nummer får dig til at danse på en måde, du helst ikke vil have filmet?', '🪩')
const debut = cat('Min musikalske debut', 'Hvilken plade, kassette eller CD var den første, du selv købte eller ønskede dig? Vælg dit yndlingsnummer fra den, og angiv cirka hvilket år du fik den.', '💿')
const story = 'Vi dansede hele natten i en baghave på Amager, og så flyttede han til Aarhus.'
const STEPS = ['year', 'artist', 'title', 'person']
const sec = (n) => () => new Date(Date.now() + n * 1000).toISOString()
let n = 0
const entry = (o, c = love) => ({ id: 'x' + n++, number: 4, total: 48, phase: 'guessing', part: 'person', parts: ['person', 'music'], cats: ['title', 'artist', 'year', 'person'], steps: STEPS, step: 0, category: c, deadline: null, remaining_ms: null, shown: {}, guessed: 7, expected: 12, ...o })
const all = { anecdote: story, year: 1976, artist: 'ABBA', title: 'Dancing Queen', cover }
const review = { owner: 'Clara', answered: true, points: 9, possible: 15, people: NAMES.filter((x) => x !== 'Clara').map((name, i) => ({ name, predicted: true, actual: i % 3 < 2, points: i % 3 < 2 ? 1 : 0 })), music: [{ category: 'title', predicted: 5, actual: 5, points: 2, possible: 2 }] }
const S = {
  'person': { entry: entry({ deadline: sec(44), shown: { anecdote: story } }) },
  'uden-historie': { entry: entry({ deadline: sec(58) }, dance) },
  'musik': { entry: entry({ part: 'music', deadline: sec(9), shown: { anecdote: story } }) },
  'tiden-er-gaaet': { entry: entry({ part: 'music', deadline: sec(-1), guessed: 11 }, dance) },
  'uden-tidsgraense': { entry: entry({}, love) },
  'debut': { entry: entry({ deadline: sec(31), shown: { own_year: 1989, anecdote: 'x'.repeat(4) + ' ' + 'En meget lang historie om en kassette, der gik i stykker i en gammel bil på vej til sommerhus. '.repeat(5) } }, debut) },
  'lukket': { entry: entry({ phase: 'locked', part: 'music' }) },
  'aar': { entry: entry({ phase: 'revealing', step: 1, shown: { anecdote: story, year: 1976 } }) },
  'kunstner': { entry: entry({ phase: 'revealing', step: 2, shown: { anecdote: story, year: 1976, artist: 'Creedence Clearwater Revival' } }) },
  'titel': { entry: entry({ phase: 'revealing', step: 3, shown: all }) },
  'lang-titel': { entry: entry({ phase: 'revealing', step: 3, shown: { ...all, title: 'The Shoop Shoop Song (It’s in His Kiss) [Remastered 2009]' } }) },
  'afsloeret': { entry: entry({ phase: 'done', step: 4, shown: { ...all, person: 'Clara' } }), hits: ['Anna', 'Finn', 'Karen'] },
  'langt-navn': { entry: entry({ phase: 'done', step: 4, shown: { ...all, person: 'Lars-Christian Frederiksen' } }), hits: NAMES },
  'forudsigelser': { event: { compare: true }, entry: entry({ phase: 'done', step: 4, shown: { ...all, person: 'Clara' } }), review },
  'stillingen': { event: { screen: 'scoreboard' }, standings: rows },
  'stillingen-16': { event: { screen: 'scoreboard' }, standings: [...rows, ...['Mads', 'Nina', 'Ole', 'Pia'].map((x, i) => row(x, 10 + i))] },
  'session': { event: { screen: 'session' }, session: { no: 1, closed: true, played: 8, winners: [{ name: 'Anna' }], standings: rows } },
  'intro': { event: { screen: 'round_intro' }, queue: q }, 'faerdig': { event: { screen: 'round_done' }, queue: q },
  'pause': { event: { paused: true } }, 'kaaring': { event: { screen: 'finale' } },
  'vinder': { event: { screen: 'finale', finale_step: 3 }, finale: { total: [{ name: 'Anna', points: 40, max: 70, score: 0.62 }] } },
  'slut': { event: { screen: 'finale', finale_step: 4 }, standings: rows },
  'lobby': { event: { screen: 'lobby', status: 'open', music_status: 'idle' } },
}
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] })
let bad = 0
for (const [w, h] of [[1920, 1080], [1280, 720]]) for (const [name, s] of Object.entries(S)) {
  const p = await b.newPage({ viewport: { width: w, height: h } })
  p.on('pageerror', (e) => { bad++; console.log('FEJL', name, e.message) })
  await p.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false }))
  await p.addInitScript(() => sessionStorage.clear())
  // Tiden på uret starter på 60, også når billedet viser et senere tidspunkt
  if (s.entry?.deadline) await p.addInitScript((k) => sessionStorage.setItem(k, '60'), `tid:${s.entry.id}:${s.entry.part}`)
  let end; await p.route('**/rest/v1/rpc/**', (r) => { const e = s.entry && { ...s.entry }; if (e?.deadline) e.deadline = end ??= e.deadline(); return r.fulfill({ json: { guests: { joined: 12, submitted: 12, names: NAMES }, pool: q, queue: q, ...s, entry: e, event: ev(s.event) } }) })
  await p.goto(BASE + '#/tv/' + 'a'.repeat(32)); await p.waitForTimeout(name === 'vinder' ? 3600 : 1700)
  if (w === 1920) await p.screenshot({ path: `${OUT}/${name}.png` })
  const r = await p.evaluate(() => {
    const out = [...document.querySelectorAll('.tv h1,.tv p:not(.tv-name),.tv blockquote,.tv strong,.tv li,.tv td,.tv .vinyl')].filter((x) => { const c = x.getBoundingClientRect(); return c.width && (c.left < 0 || c.top < 0 || c.right > innerWidth + 1 || c.bottom > innerHeight + 1 || x.scrollWidth > x.clientWidth + 3 && getComputedStyle(x).display !== 'inline' && !x.matches('.vinyl')) }).map((x) => x.className + ':' + x.textContent.slice(0, 30))
    return { out, len: document.body.innerText.trim().length }
  })
  if (r.out.length || r.len <= 20) { bad++; console.log('KLIPPET', w, name, r.len, r.out.join(' | ')) }
  await p.close()
}
await b.close(); console.log(bad ? `${bad} fejl` : `Alle ${Object.keys(S).length} scener kan være der i begge størrelser`); process.exitCode = bad ? 1 : 0
