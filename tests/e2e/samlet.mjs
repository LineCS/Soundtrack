// Person og musik på én gang: 12 telefoner, TV og panel. Kør først tests/local-db.sh og "npx vite --port 5173".
import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import pg from 'pg'
import { chromium } from 'playwright-core'
const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/'; const SHOTS = new URL('./shots/', import.meta.url).pathname; mkdirSync(SHOTS, { recursive: true })
const token = () => randomBytes(24).toString('hex'); const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const rpc = async (fn, a) => { const r = await fetch('http://127.0.0.1:54321/rpc/' + fn, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) }); const t = await r.text(); if (!r.ok) throw new Error(fn + ' ' + t); return t ? JSON.parse(t) : null }
const db = new pg.Client({ host: '127.0.0.1', port: 54329, user: 'postgres', password: 'postgres' }); await db.connect()
let checks = 0; const ok = (c, m) => { if (!c) throw new Error('FEJL: ' + m); checks++; console.log('✓', m) }
const S = token(); await db.query('insert into quiz.admin_sessions(token_hash) values (quiz.hash($1))', [S])
const ev = await rpc('admin_create_event', { p_session: S, p_name: 'Samlet', p_subtitle: '', p_date: null, p_guests: 12 })
const state = () => rpc('admin_state', { p_session: S, p_event: ev }); const NAMES = ['Anna', 'Bo', 'Clara', 'David', 'Eva', 'Finn', 'Gitte', 'Hans', 'Ida', 'Jens', 'Karen', 'Lars-Christian']
let s = await state(); const code = s.event.code; const G = []
for (let i = 0; i < 12; i++) { const t = token(); const { id } = await rpc('guest_join', { p_code: code, p_name: NAMES[i], p_token: t }); await rpc('guest_save_answer', { p_token: t, p_question: s.questions[1 + i % 3].id, p_vals: { artist: 'ABBA', title: 'Waterloo', year: 1974, anecdote: 'Den spillede hele sommeren, og jeg nægtede at gå hjem, før den var forbi.' } }); await rpc('guest_submit', { p_token: t }); G.push({ t, id }) }
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] }); const errors = []
const open = async (hash, boss, o = { viewport: { width: 375, height: 667 } }) => { const c = await b.newContext({ locale: 'da-DK', ...o }); if (boss) await c.addInitScript((x) => localStorage.setItem('quizmaster', x), S); const p = await c.newPage(); p.setDefaultTimeout(20000); p.on('pageerror', (e) => errors.push(e.message)); await p.goto(BASE + hash); return p }
const panel = await open(`#/admin/${ev}/indstillinger`, true, { viewport: { width: 1180, height: 820 } })
await panel.getByLabel(/^Hvordan svarer gæsterne/).selectOption({ label: 'Det hele på én gang' }); ok(await panel.getByLabel(/^Tid til at svare på det hele/).inputValue() === '120', 'Samlet er tiden 120 sekunder, til den ændres'); await panel.getByLabel(/^Tid til at svare på det hele/).fill('30'); await panel.screenshot({ path: SHOTS + 'samlet-valg.png', fullPage: true })
await panel.getByRole('button', { name: 'Gem', exact: true }).click(); await panel.getByText('Gemt', { exact: true }).waitFor(); ok((await state()).event.answer_mode === 'together', 'Valget under Opsætning bliver gemt'); await panel.goto(BASE + '#/admin/' + ev)
const tv = await open('#/tv/' + s.event.display_token, false, { viewport: { width: 1920, height: 1080 } })
const phones = await Promise.all(G.map((g, i) => open(`#/e/${code}/${g.t}`, i === 0)))
const flow = async (a) => { const x = await state(); return rpc('admin_flow', { p_session: S, p_event: ev, p_action: a, p_version: x.event.version, p_arg: null }) }
const till = async (f, ms = 40000) => { const end = Date.now() + ms; for (;;) { const x = await state(); if (f(x)) return x; if (Date.now() > end) throw new Error('Tiden løb ud: ' + JSON.stringify([x.entry?.part, x.entry?.phase, x.event.paused])); await sleep(120) } }
const count = async (p, n) => p.waitForFunction((n) => document.querySelector('.answered b')?.textContent === String(n), n, { timeout: 9000 })
const send = async (p) => { const n = p.getByRole('button', { name: 'Videre til musikken' }); if (await n.count()) await n.click().catch(() => {}); await p.getByRole('button', { name: /^Send mit svar|^Gem ændringen/ }).click() }
const answer = async (i, own) => { const p = phones[i]
  if (own) { await p.locator('.people button').nth(1).click(); const sel = p.locator('form select'); for (let k = 0; k < await sel.count(); k++) await sel.nth(k).selectOption('3') }
  else { await p.locator('.people button').nth(i % 11).click(); await p.getByLabel('Sangtitel').fill('waterloo'); await p.getByLabel('Sangtitel').press('Enter'); await p.getByLabel('Kunstner').fill('abba'); await p.getByLabel('Udgivelsesår').fill('1974') }
  await send(p); await p.getByText('Dit svar er modtaget').waitFor() }
await flow('start_pool'); await flow('next')

s = await state(); let v = s.event.version; let owner = (await db.query('select owner_id from quiz.entries where id=$1', [s.entry.id])).rows[0].owner_id; let oi = G.findIndex((g) => g.id === owner)
await Promise.all(phones.map((p) => p.locator('.people').waitFor())); ok(s.entry.part === 'all' && await tv.getByText('Hvem har valgt sangen, og hvad hedder den?').isVisible(), 'Alle telefoner viser person og musik på samme skærm, og TV’et stiller begge spørgsmål')
const left = Number(await tv.locator('.tv-time').innerText()); ok(left > 20 && left <= 30, `Den valgte tid bruges: ${left} af 30 sek. tilbage på TV’et`)
const g1 = [0, 1, 2, 3, 4].filter((i) => i !== oi)[1]; await phones[g1].screenshot({ path: SHOTS + 'samlet-gaest.png' }); await phones[oi].screenshot({ path: SHOTS + 'samlet-ejer.png', fullPage: true })
const nx = phones[g1].getByRole('button', { name: 'Videre til musikken' }); await nx.click(); await phones[g1].getByRole('button', { name: 'Send mit svar' }).waitFor(); await sleep(700); ok(await phones[g1].evaluate(() => { const r = document.querySelector('h2.part').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight / 2 }) && !(await db.query('select 1 from quiz.guesses where entry_id=$1 and confirmed <> $2', [s.entry.id, '{}'])).rowCount, 'Knappen fører først ned til musikken og sender ikke for tidligt'); await phones[g1].screenshot({ path: SHOTS + 'samlet-musik.png' })
await answer(g1, false); await Promise.all([count(tv, 1), count(phones[g1], 1)]); ok(true, 'Første svar kan ses på TV og telefon')
await answer(oi, true); await Promise.all([count(tv, 2), count(phones[g1], 2)]); ok(await phones[oi].locator('.answered').innerText() === await phones[g1].locator('.answered').innerText(), 'Ejeren tæller med som alle andre og får samme skærm')
const rest = G.map((_, i) => i).filter((i) => i !== g1 && i !== oi); await Promise.all(rest.slice(0, 6).map((i) => answer(i, false))); await Promise.all([count(tv, 8), count(phones[g1], 8)]); ok(true, 'Tallet følger med, mens seks svarer samtidig')
await sleep(500); await tv.screenshot({ path: SHOTS + 'samlet-tv.png' }); await phones[g1].screenshot({ path: SHOTS + 'samlet-kvittering.png' })
// Pause fra quizmasterens telefon
await phones[0].locator('.remote .pause').click(); s = await till((x) => x.event.paused); await phones[5].getByText('Vi holder pause').waitFor(); const r0 = s.entry.remaining_ms; await sleep(2500); s = await state(); ok(s.entry.remaining_ms === r0, 'Pausen holder tiden stille')
await phones[0].locator('.remote .btn', { hasText: 'Fortsæt' }).click(); await till((x) => !x.event.paused)
// En når kun at vælge uden at sende, og tiden løber ud
const lazy = rest[6]; await phones[lazy].locator('.people button').first().click(); await phones[lazy].getByLabel('Kunstner').fill('abba')
s = await till((x) => x.entry.phase === 'locked'); await sleep(3000); s = await state(); ok(s.entry.phase === 'locked' && s.entry.step === 0 && s.event.version === v + 3, 'Når tiden er gået, lukkes der præcis én gang, og facit venter')
const d = (await db.query('select vals, confirmed from quiz.guesses where entry_id=$1 and participant_id=$2', [s.entry.id, G[lazy].id])).rows[0]; ok(d.vals.person && d.vals.artist === 'abba' && !d.confirmed.length, 'Valg, der ikke er sendt, tæller med, både person og musik')
while ((await state()).entry.phase !== 'done') await flow('reveal'); await phones[g1].getByText('Så er alt afsløret').waitFor(); await phones[oi].getByText('Det var din bekendelse').waitFor()
const m = (await db.query("select points from quiz.scores where entry_id=$1 and participant_id=$2 and category='title'", [s.entry.id, G[g1].id])).rows[0].points; ok(m === 2, 'Point for musikken er givet'); await phones[oi].screenshot({ path: SHOTS + 'samlet-ejer-facit.png', fullPage: true })
// Næste sang: genindlæst telefon og tidlig lukning fra panelet
await flow('next'); s = await state(); oi = G.findIndex((g) => g.id === s.entry && 0); const o2 = (await db.query('select owner_id from quiz.entries where id=$1', [s.entry.id])).rows[0].owner_id; const x = [3, 4].find((i) => G[i].id !== o2)
await phones[x].locator('.people button').first().click(); await phones[x].getByLabel('Sangtitel').fill('waterloo'); await phones[x].reload(); await phones[x].locator('.people button[aria-pressed=true]').waitFor(); ok(await phones[x].getByLabel('Sangtitel').inputValue() === 'waterloo', 'Genindlæses telefonen midt i det hele, er valgene bevaret')
await panel.locator('.action .btn', { hasText: 'Luk for gæt' }).click(); await till((y) => y.entry.phase === 'locked', 5000); ok(true, 'Den gule knap lukker stadig før tid')
ok(await phones[g1].evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Ingen vandret rulning'); ok(!errors.length, 'Ingen fejl på siderne ' + errors.join(' | ')); console.log(`${checks} kontroller bestået`)
await b.close(); await db.end()
