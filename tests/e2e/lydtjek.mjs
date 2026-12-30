// En gæst vælger sange, der ikke er forbundet til Spotify. Kør først tests/local-db.sh og "npx vite --port 5173".
import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import pg from 'pg'
import { chromium } from 'playwright-core'
const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/'; const SHOTS = new URL('./shots/', import.meta.url).pathname; mkdirSync(SHOTS, { recursive: true })
const token = () => randomBytes(24).toString('hex'); const ID = '4xiaE15ARCs5CVPA6J8gmC', LINK = 'https://open.spotify.com/track/' + ID
const rpc = async (fn, a) => { const r = await fetch('http://127.0.0.1:54321/rpc/' + fn, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) }); const t = await r.text(); if (!r.ok) throw new Error(fn + ' ' + t); return t ? JSON.parse(t) : null }
const db = new pg.Client({ host: '127.0.0.1', port: 54329, user: 'postgres', password: 'postgres' }); await db.connect()
let checks = 0; const ok = (c, m) => { if (!c) throw new Error('FEJL: ' + m); checks++; console.log('✓', m) }
const S = token(); await db.query('insert into quiz.admin_sessions(token_hash) values (quiz.hash($1))', [S])
const ev = await rpc('admin_create_event', { p_session: S, p_name: 'Lydtjek', p_subtitle: '', p_date: null, p_guests: 12 })
const { event: { code } } = await rpc('admin_state', { p_session: S, p_event: ev })
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] }); const c = await b.newContext({ locale: 'da-DK', viewport: { width: 375, height: 667 } }); const p = await c.newPage(); p.setDefaultTimeout(15000)
const errors = []; p.on('pageerror', (e) => errors.push(e.message))
// Sangopslaget efterlignes: John Norum findes ikke på Spotify, det gør The Bangles. Første opslag på “Sen” svarer ikke.
let down = 1; const asked = []
await c.route('**/functions/v1/musik', async (r) => {
  const { q, pick } = r.request().postDataJSON(); const json = (x) => r.fulfill({ json: x })
  if (q !== undefined) return json([{ artist: 'John Norum', title: 'Eternal Flame', album: 'Total Control', mbid: 'a' }, { artist: 'Bangles', title: 'Eternal Flame', album: 'Everything', mbid: 'b' }, { artist: 'Sen', title: 'Senere', mbid: 'c' }])
  asked.push(pick.artist)
  if (pick.artist === 'Sen' && down-- > 0) return r.fulfill({ status: 500, body: '{}' })
  return json({ ...pick, year: 1988, ...(pick.artist === 'John Norum' || pick.artist === 'Ukendt' ? {} : { link: LINK }) })
})
await c.route('https://coverartarchive.org/**', (r) => r.abort())
const B = (n) => p.getByRole('button', { name: n }); const saved = async () => (await db.query('select a.vals from quiz.answers a where event_id=$1 order by updated_at', [ev])).rows.map((r) => r.vals)
const shot = (n) => p.screenshot({ path: SHOTS + n + '.png', fullPage: true })
await p.goto(`${BASE}#/e/${code}`); await p.getByLabel('Dit navn').fill('Mads'); await B('Kom i gang').click()
const pick = async (cat, artist) => { await p.locator('.cat').nth(cat).click(); await p.getByLabel('Find sangen').fill('eternal flame'); await p.locator('.hits button', { hasText: artist }).click(); await p.locator('.picked').waitFor() }

await pick(0, 'John Norum'); await p.locator('textarea').fill('Min historie'); await B('Færdig').click()
await p.getByRole('heading', { name: 'Sangen er ikke forbundet' }).waitFor(); await shot('lyd-1-besked'); ok(true, 'Uden Spotify-link får gæsten besked, når svaret gøres færdigt')
await B('Søg efter en anden udgave').click(); ok(await p.getByLabel('Find sangen').inputValue() === 'Eternal Flame', 'Søgningen er udfyldt med titlen'); await p.locator('.hits button', { hasText: 'Bangles' }).click(); await p.getByText('Tjek den i Spotify').waitFor()
ok(await p.locator('textarea').inputValue() === 'Min historie', 'Historien er bevaret'); await B('Færdig').click(); await p.locator('.cat.done').waitFor(); ok(!(await p.locator('.mute').count()), 'En forbundet sang går lige igennem')

await pick(1, 'John Norum'); await B('Færdig').click(); await p.getByLabel('Link fra Spotify').fill('https://open.spotify.com/album/' + ID); await p.getByText('Linket skal være til selve sangen').waitFor(); ok(await B('Gem den alligevel').isVisible(), 'Et link til et album bliver ikke godtaget som sang')
await p.getByLabel('Link fra Spotify').fill(`Hør Eternal Flame https://open.spotify.com/intl-da/track/${ID}?si=1`); await p.getByText('Nu kan sangen spille').waitFor(); await p.waitForTimeout(500); await shot('lyd-2-forbundet'); await B('Færdig').click(); await p.locator('.cat.done').nth(1).waitFor(); ok(true, 'Et indsat link til sangen løser det')

await pick(2, 'Sen'); await B('Færdig').click(); await p.locator('.cat.done').nth(2).waitFor(); ok(asked.filter((x) => x === 'Sen').length === 2 && !(await p.locator('.mute').count()), 'Svarer opslaget ikke første gang, prøves det igen af sig selv')

await p.locator('.cat').nth(3).click(); await B('Jeg kan ikke finde den. Skriv selv').click(); await p.getByLabel('Kunstner', { exact: true }).fill('Ukendt'); await p.getByLabel('Sangtitel').fill('Kassettebånd'); await B('Færdig').click(); await B('Gem den alligevel').click()
await p.locator('.mute').waitFor(); ok(await p.locator('.mute').count() === 1, 'Kan sangen ikke findes, kan den gemmes alligevel, og kategorien viser det'); await shot('lyd-3-oversigt')
await pick(4, 'John Norum'); await p.getByText('Vi fandt ikke sangen').waitFor(); await p.waitForTimeout(1200); await p.reload(); await p.locator('.cat').first().waitFor()
await B(/^Send 5 svar/).click(); await p.getByText('2 sange er ikke forbundet til Spotify').waitFor(); await shot('lyd-4-send'); ok(true, 'Afsendelsen siger også til, fx hvis telefonen er genindlæst')
await B('Ret den første').click(); await p.getByLabel('Sangtitel').waitFor(); await B('Færdig').click(); await B('Gem den alligevel').click(); await B(/^Send alligevel|^Send 5 svar/).click()
if (await B('Send alligevel').count()) await B('Send alligevel').click()
await p.getByText('Tak, Mads').waitFor(); const v = await saved(); ok(v.length === 5 && v.filter((x) => x.link === LINK).length === 3, 'Alle fem svar er sendt, tre med link til sangen'); ok(!errors.length, 'Ingen fejl i browseren')
console.log(checks + ' tjek bestået'); await b.close(); await db.end()
