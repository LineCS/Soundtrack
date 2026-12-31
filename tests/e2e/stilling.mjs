// Stillingen mellem sangene: 12 gæster, TV, panel og quizmasterens telefon. Kør først tests/local-db.sh og "npx vite --port 5173".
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
const ev = await rpc('admin_create_event', { p_session: S, p_name: 'Stilling', p_subtitle: '', p_date: null, p_guests: 12 }); await rpc('admin_update_event', { p_session: S, p_event: ev, p_patch: { answer_mode: 'together' } })
const NAMES = ['Anna', 'Bo', 'Clara', 'David', 'Eva', 'Finn', 'Gitte', 'Hans', 'Ida', 'Jens', 'Karen', 'Lars-Christian']; const state = () => rpc('admin_state', { p_session: S, p_event: ev })
let s = await state(); const code = s.event.code; const G = []
for (let i = 0; i < 12; i++) { const t = token(); const { id } = await rpc('guest_join', { p_code: code, p_name: NAMES[i], p_token: t }); if (i < 4) { await rpc('guest_save_answer', { p_token: t, p_question: s.questions[1 + i].id, p_vals: { artist: 'ABBA', title: 'Waterloo', year: 1974 } }); await rpc('guest_submit', { p_token: t }) } G.push({ t, id }) }
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] }); const errors = []
const open = async (hash, boss, o = { viewport: { width: 375, height: 667 } }) => { const c = await b.newContext({ locale: 'da-DK', ...o }); if (boss) await c.addInitScript((x) => localStorage.setItem('quizmaster', x), S); const p = await c.newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => errors.push(e.message)); await p.goto(BASE + hash); return p }
const tv = await open('#/tv/' + s.event.display_token, false, { viewport: { width: 1920, height: 1080 } }); const panel = await open('#/admin/' + ev, true, { viewport: { width: 1180, height: 820 } }); const boss = await open(`#/e/${code}/${G[0].t}`, true); const phone = await open(`#/e/${code}/${G[5].t}`)
const main = () => panel.locator('.action .btn:not(.second)'); const go = async (t) => { await main().filter({ hasText: t }).click({ timeout: 8000 }) }
const till = async (f) => { for (let i = 0; i < 80; i++) { const x = await state(); if (f(x)) return state(); await sleep(100) } throw new Error('Tiden løb ud') }
const flow = async (a) => { const x = await state(); return rpc('admin_flow', { p_session: S, p_event: ev, p_action: a, p_version: x.event.version, p_arg: null }) }
// Forskellige gæster er gode i hver runde, så rækkefølgen skifter
const song = async (good) => { const x = await state(); const own = (await db.query('select owner_id from quiz.entries where id=$1', [x.entry.id])).rows[0].owner_id
  for (let i = 0; i < 12; i++) if (G[i].id !== own) await rpc('guest_save_guess', { p_token: G[i].t, p_entry: x.entry.id, p_part: 'all', p_confirm: true, p_vals: good.includes(i) ? { person: own, title: 'Waterloo', artist: 'ABBA' } : i % 3 ? { title: 'Waterloo' } : { artist: 'ABBA' } })
  await flow('lock'); while ((await state()).entry.phase !== 'done') await flow('reveal') }
const names = () => tv.locator('.tv-rank li span').allInnerTexts(); const tops = () => tv.locator('.tv-rank li').evaluateAll((l) => l.map((x) => { const r = x.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)].join() }))
await flow('start_pool'); await flow('next'); await song([4, 5])
await go('Vis stillingen'); await tv.locator('.tv-ladder').waitFor(); await sleep(3000); const first = await names(); ok(first.length === 12 && await tv.locator('.tv-rank em').evaluateAll((l) => l.every((x) => !x.textContent)), 'Efter facit viser den gule knap stillingen, første gang uden pile')
await phone.getByText(/^Du er nr\. \d+$/).waitFor(); ok(true, 'Gæsten ser sin egen placering på telefonen')
await boss.locator('.remote .btn', { hasText: 'Næste besvarelse' }).click(); s = await till((x) => x.entry?.phase === 'guessing'); ok(s.pool.played === 1, 'Fra stillingen går den gule knap til næste sang, også fra quizmasterens telefon')
await song([5, 7, 8]); await go('Vis stillingen'); await tv.locator('.tv-ladder').waitFor(); await sleep(500)
const seen = await tv.locator('.tv-rank li').evaluateAll((l) => l.map((x) => { const r = x.getBoundingClientRect(); return [x.querySelector('span').textContent, r.left, r.top] }).sort((a, c) => a[1] - c[1] || a[2] - c[2]).map((x) => x[0]))
ok(JSON.stringify(seen) === JSON.stringify(first), 'Stillingen starter, som den var sidst'); await tv.screenshot({ path: SHOTS + 'stilling-1.png' }); await sleep(1700); await tv.screenshot({ path: SHOTS + 'stilling-2.png' }); await sleep(2600); await tv.screenshot({ path: SHOTS + 'stilling-3.png' })
const now = await names(); const st = (await state()).standings; ok(JSON.stringify(now) === JSON.stringify(st.map((x) => x.name)) && JSON.stringify(now) !== JSON.stringify(first), 'Så rykker navnene, og den ender som i panelet'); ok(/▲/.test(await tv.locator('.tv-rank').innerText()), 'Man kan se, hvem der er rykket op')
ok(await tv.evaluate(() => { const b = document.querySelector('.tv-ladder > div:last-child').getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight }) && new Set(await tops()).size === 12, 'Alle 12 kan være på skærmen'); await phone.screenshot({ path: SHOTS + 'stilling-telefon.png' })
await tv.reload(); await tv.locator('.tv-ladder').waitFor(); await sleep(4000); ok(JSON.stringify(await names()) === JSON.stringify(now) && /▲/.test(await tv.locator('.tv-rank').innerText()), 'Efter en genindlæsning viser TV’et det samme')
await main().dblclick(); await till((x) => x.entry?.phase === 'guessing'); await sleep(2500); s = await state(); ok(s.entry.phase === 'guessing' && s.pool.played === 2, 'Dobbelttryk på stillingen starter kun én sang')
await song([1]); await panel.getByRole('button', { name: 'Næste besvarelse uden stillingen' }).click(); await till((x) => x.pool.played === 3 && x.entry?.phase === 'guessing'); ok(true, 'Man kan springe stillingen over')
await song([2]); await main().filter({ hasText: 'Afslut puljen' }).waitFor(); ok(true, 'Efter den sidste sang vises stillingen ikke, så kåringen er en overraskelse')
await rpc('admin_reset_event', { p_session: S, p_event: ev, p_scope: 'quiz', p_confirm: 'Stilling' }); await flow('start_pool'); await flow('next'); await song([3]); await go('Vis stillingen'); await tv.locator('.tv-ladder').waitFor(); await sleep(2500); ok(!/[▲▼]/.test(await tv.locator('.tv-rank').innerText()), 'Efter en nulstilling begynder stillingen forfra')
ok(!errors.length, 'Ingen fejl på siderne ' + errors.join(' | ')); console.log(`${checks} kontroller bestået`); await b.close(); await db.end()
