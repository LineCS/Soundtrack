// 12 telefoner, TV, panel og quizmasterens egen telefon, mens tiden går. Kør først tests/local-db.sh og "npx vite --port 5173".
import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import pg from 'pg'
import { chromium } from 'playwright-core'
const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/'; const LIM = 12
const SHOTS = new URL('./shots/', import.meta.url).pathname; mkdirSync(SHOTS, { recursive: true })
const token = () => randomBytes(24).toString('hex'); const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const rpc = async (fn, a) => { const r = await fetch('http://127.0.0.1:54321/rpc/' + fn, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) }); const t = await r.text(); if (!r.ok) throw new Error(fn + ' ' + t); return t ? JSON.parse(t) : null }
const db = new pg.Client({ host: '127.0.0.1', port: 54329, user: 'postgres', password: 'postgres' }); await db.connect()
let checks = 0; const ok = (c, m) => { if (!c) throw new Error('FEJL: ' + m); checks++; console.log('✓', m) }
const S = token(); await db.query('insert into quiz.admin_sessions(token_hash) values (quiz.hash($1))', [S])
const ev = await rpc('admin_create_event', { p_session: S, p_name: 'Tidstest', p_subtitle: '', p_date: null, p_guests: 12 })
const state = () => rpc('admin_state', { p_session: S, p_event: ev })
let s = await state(); const code = s.event.code
for (const q of s.questions) await rpc('admin_save_question', { p_session: S, p_event: ev, p_id: q.id, p_data: { title: q.title, prompt: q.prompt, config: { ...q.config, time_limit: LIM } } })
const G = []
for (let i = 0; i < 12; i++) { const t = token(); const { id } = await rpc('guest_join', { p_code: code, p_name: 'Gæst ' + (i + 1), p_token: t }); await rpc('guest_save_answer', { p_token: t, p_question: s.questions[1 + i % 3].id, p_vals: { artist: 'ABBA', title: 'Sang ' + i, year: 1975 } }); await rpc('guest_submit', { p_token: t }); G.push({ t, id }) }
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] }); const errors = []
const open = async (hash, boss, o = { viewport: { width: 390, height: 844 } }) => { const c = await b.newContext({ locale: 'da-DK', ...o }); if (boss) await c.addInitScript((x) => localStorage.setItem('quizmaster', x), S); const p = await c.newPage(); p.setDefaultTimeout(25000); p.on('pageerror', (e) => errors.push(e.message)); await p.goto(BASE + hash); return p }
const tv = await open('#/tv/' + s.event.display_token, false, { viewport: { width: 1920, height: 1080 } })
const panel = await open('#/admin/' + ev, true, { viewport: { width: 1180, height: 820 } })
const phones = await Promise.all(G.map((g, i) => open(`#/e/${code}/${g.t}`, i === 0)))
const boss = phones[0]; const flow = async (a) => { const x = await state(); return rpc('admin_flow', { p_session: S, p_event: ev, p_action: a, p_version: x.event.version, p_arg: null }) }
// Hentes igen, for et svar midt i et skift kan have det gamle versionsnummer (en knap med det bliver bare afvist)
const till = async (f, ms = 30000) => { const end = Date.now() + ms; for (;;) { const x = await state(); if (f(x)) return await state(); if (Date.now() > end) throw new Error('Tiden løb ud: ' + JSON.stringify([x.entry?.part, x.entry?.phase, x.event.paused])); await sleep(120) } }
await flow('start_pool'); await flow('next')

// 1. Alle skærme er fremme. To vælger uden at sende. Ingen trykker på noget.
s = await state(); const v = s.event.version, e1 = s.entry.id
const owner = (await db.query('select owner_id from quiz.entries where id=$1', [e1])).rows[0].owner_id
const lazy = G.map((g, i) => i).filter((i) => i > 0 && G[i].id !== owner).slice(0, 2)
await phones[lazy[0]].locator('.people button').first().click()
await phones[lazy[1]].waitForFunction(() => Number(document.querySelector('.clock b')?.textContent) <= 1); await phones[lazy[1]].locator('.people button').first().click()
s = await till((x) => x.entry.part === 'music'); console.log('  trin', s.event.version - v, s.entry.phase); ok(s.event.version === v + 1 && s.entry.phase === 'guessing', 'Fra person til musik af sig selv, præcis ét trin med 14 skærme fremme')
const drafts = (await db.query("select count(*)::int n from quiz.guesses where entry_id=$1 and vals ? 'person' and participant_id = any($2)", [e1, lazy.map((i) => G[i].id)])).rows[0].n
ok(drafts === 2, 'Valg, der ikke er sendt, er med, også et fra det sidste sekund')
await tv.getByText('Hvilket nummer er det?').waitFor(); await phones[3].waitForFunction(() => Number(document.querySelector('.clock b')?.textContent) > 1); const a = Number(await tv.locator('.tv-time').innerText()), c = Number(await phones[3].locator('.clock b').innerText()); ok(a >= LIM - 3 && Math.abs(a - c) <= 1, `Frisk nedtælling til musikken, TV ${a} og telefon ${c}`)
// TV'et genindlæses lige ved nul
await tv.waitForFunction(() => Number(document.querySelector('.tv-time')?.textContent) <= 0); await tv.reload()
await till((x) => x.entry.phase === 'locked'); await sleep(4000); s = await state(); ok(s.event.version === v + 2 && s.entry.phase === 'locked' && s.entry.step === 0, 'Der lukkes selv for svar, og facit venter på quizmasteren')
await tv.getByText('Der er lukket for svar').waitFor()

// 2. Pause lige før nul fra quizmasterens egen telefon
while ((await state()).entry.phase !== 'done') await flow('reveal'); await flow('next')
await boss.waitForFunction(() => /^[12]$/.test(document.querySelector('.clock b')?.textContent ?? '')); await boss.locator('.remote .pause').click()
s = await till((x) => x.event.paused); const rest = s.entry.remaining_ms; await tv.getByText('Pause', { exact: true }).waitFor()
await phones[5].getByText('Vi holder pause').waitFor(); const f1 = await tv.locator('.tv-time').innerText(); await tv.screenshot({ path: SHOTS + 'tv-pause-tid.png' }); await boss.screenshot({ path: SHOTS + 'boss-pause.png' }); await sleep(4500)
s = await state(); ok(s.event.paused && s.entry.part === 'person' && s.entry.remaining_ms === rest && await tv.locator('.tv-time').innerText() === f1, `Pausen holder tiden stille på ${f1} sek.`)
await boss.locator('.remote .btn', { hasText: 'Fortsæt' }).click(); s = await till((x) => x.entry.part === 'music'); ok(s.entry.phase === 'guessing', 'Efter pausen går den videre fra samme sekund')
await panel.screenshot({ path: SHOTS + 'panel-pause.png' }); await boss.screenshot({ path: SHOTS + 'boss-tid.png' })

// 3. Den gule knap trykkes i samme øjeblik, som tiden går
const v3 = s.event.version; const at = new Date(s.entry.deadline).getTime() + 2000
await sleep(Math.max(0, at - Date.now())); await Promise.all([panel.locator('.action .btn:not(.second)').click({ force: true }).catch(() => {}), boss.locator('.remote .btn').first().click({ force: true }).catch(() => {})])
await till((x) => x.entry.phase !== 'guessing'); await sleep(2500); s = await state(); ok(s.event.version === v3 + 1 && s.entry.phase === 'locked' && s.entry.step === 0, 'Tryk i samme øjeblik på panel og telefon giver kun ét trin')
// 4. Man kan stadig gå videre før tid
while ((await state()).entry.phase !== 'done') await flow('reveal'); await flow('next'); await panel.locator('.action .btn', { hasText: 'Videre til musikken' }).click(); await till((x) => x.entry.part === 'music', 4000); ok(true, 'Den gule knap går stadig videre før tid')
ok(!errors.length, 'Ingen fejl på siderne ' + errors.join(' | ')); console.log(`${checks} kontroller bestået`)
await b.close(); await db.end()
