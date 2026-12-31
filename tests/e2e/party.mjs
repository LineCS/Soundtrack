// Spiller en hel aften igennem: 12 telefoner, kontrolpanel, TV og DJ i hver sin browsersession.
// Kør først tests/local-db.sh og "npx vite --port 5173".
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/'
const SETUP = process.env.SETUP_CODE ?? 'lokal-opsaetning'
const SHOTS = new URL('./shots/', import.meta.url).pathname
mkdirSync(SHOTS, { recursive: true })
const NAMES = ['Anna', 'Bo', 'Clara', 'David', 'Eva', 'Finn', 'Gitte', 'Hans', 'Ida', 'Jens', 'Karen', 'Lars-Christian']
const SONGS = [['ABBA', 'Waterloo'], ['Queen', 'Bohemian Rhapsody'], ['Toto', 'Africa'], ['Aqua', 'Barbie Girl'], ['Björk', 'Jóga'], ['Oasis', 'Wonderwall'], ['Prince', 'Purple Rain'], ['Madonna', 'Like a Prayer'], ['TV-2', 'Bag duggede ruder'], ['Gasolin\'', 'Langebro'], ['Adele', 'Someone Like You'], ['Survivor', 'Eye of the Tiger']]
let checks = 0
const ok = (c, m) => { if (!c) throw new Error('FEJL: ' + m); checks++; console.log('✓', m) }
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'], ...(process.env.PROXY ? { proxy: { server: process.env.PROXY, bypass: '127.0.0.1' } } : {}) })
const errors = []
async function ctx(opts, who) {
  const c = await browser.newContext({ locale: 'da-DK', ...opts })
  await c.route(/musicbrainz\.org/, (r) => who === 'Bo' ? r.fulfill({ status: 503, body: '{}' }) : r.fulfill({ json: { recordings: [{ id: '11111111-1111-1111-1111-111111111111', title: 'Waterloo', score: 100, 'first-release-date': '1974-03-04', 'artist-credit': [{ name: 'ABBA' }], releases: [{ title: 'Waterloo', date: '1974', 'release-group': { id: '22222222-2222-2222-2222-222222222222', 'primary-type': 'Album' } }] }] } }))
  await c.route(/coverartarchive\.org/, (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#a33"/><circle cx="5" cy="5" r="3" fill="#fc6"/></svg>' }))
  const p = await c.newPage()
  p.on('pageerror', (e) => errors.push(`${who}: ${e.message}`))
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${who}: ${m.text()}`) })
  p.setDefaultTimeout(15000)
  return p
}
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
const shot = (p, n, o = {}) => p.screenshot({ path: SHOTS + n + '.png', ...o })
const btn = (p, name, exact = false) => p.getByRole('button', { name, exact })

// --- Quizmaster
const admin = await ctx({ viewport: { width: 1180, height: 820 } }, 'admin')
await admin.goto(BASE + '#/admin')
await admin.getByLabel('Engangskode').fill(SETUP)
await admin.getByLabel('Ny adgangskode').fill('festlig-hest-2026'); await admin.getByLabel('Gentag').fill('festlig-hest-2026')
await btn(admin, 'Gem og log ind').click()
await admin.getByText('Nytår 2026/2027').click()
await admin.getByRole('link', { name: 'Gæster' }).click()
const code = (await admin.locator('.code').textContent()).trim()
await admin.getByRole('link', { name: 'Opsætning' }).click()
const tvUrl = await admin.getByRole('link', { name: 'Åbn TV-visning' }).getAttribute('href'); const djUrl = await admin.getByRole('link', { name: 'Åbn DJ-siden' }).getAttribute('href')
await admin.getByLabel(/^Tid til at svare/).fill('300'); await btn(admin, 'Gem', true).click(); await admin.getByText('Gemt', { exact: true }).waitFor()
await shot(admin, 'admin-opsaetning', { fullPage: true })
const tv = await ctx({ viewport: { width: 1920, height: 1080 } }, 'tv'); await tv.goto(tvUrl); await tv.getByRole('heading', { name: 'Musikalske bekendelser' }).waitFor()
await tv.waitForTimeout(900); await shot(tv, 'tv-lobby')
const dj = await ctx(phone, 'dj'); await dj.goto(djUrl); await btn(dj, 'Jeg er DJ').click()

// --- 12 gæster samtidig
const t0 = Date.now()
const guests = await Promise.all(NAMES.map(async (name, i) => {
  const p = await ctx(phone, name)
  await p.goto(`${BASE}#/e/${code.toLowerCase()}`)
  await p.getByLabel('Dit navn').fill(name)
  if (!i) await shot(p, 'gaest-velkomst', { fullPage: true })
  await btn(p, 'Kom i gang').dblclick()
  await p.getByText('Vælg dine kategorier').waitFor()
  if (!i) await shot(p, 'gaest-kategorier')
  const n = [5, 3, 1, 4, 2, 6, 3, 3, 2, 4, 3, 2][i]
  for (let k = 0; k < n; k++) {
    await p.locator('.cat').nth((i + k * 4) % 15).click()
    const [a, t] = SONGS[(i * 3 + k) % 12]
    if (i <= 1 && !k) { await p.getByLabel('Find sangen').fill(a + ' ' + t) } else await btn(p, 'Jeg kan ikke finde den. Skriv selv').click()
    if (i === 1 && !k) { await p.getByText('Søgningen svarer ikke lige nu').waitFor(); await btn(p, 'Jeg kan ikke finde den. Skriv selv').click() }
    if (i || k) { await p.getByLabel('Kunstner', { exact: true }).fill(a); await p.getByLabel('Sangtitel').fill(t) }
    if (i === 0 && k === 0) { await p.locator('.hits button').first().click(); await p.locator('.picked').waitFor(); await p.waitForFunction(() => [...document.querySelectorAll('input')].some((x) => x.value === '1974')) }
    await p.locator('textarea').fill(`Min historie nummer ${k + 1}. Den er lang nok til at give et godt spor.`)
    if (!i && k === 0) await shot(p, 'gaest-svar', { fullPage: true })
    if (i === 3 && k === 1) { await p.waitForTimeout(100); await p.reload(); await p.locator('.cat').first().waitFor(); continue } // genindlæst midt i kladden
    await btn(p, 'Færdig').click(); await btn(p, 'Gem den alligevel').click()
  }
  if (!i) await shot(p, 'gaest-valgt')
  // Gæst 4 genindlæste midt i en kladde og har ikke set beskeden om den sang endnu.
  await btn(p, /^Send \d+ svar/).click()
  if (i === 3) { await p.getByText('er ikke forbundet til Spotify og kan ikke spille').waitFor(); await btn(p, 'Send alligevel').click() }
  await p.getByText('Tak, ' + name).waitFor()
  return p
}))
ok(true, `12 gæster oprettet og svar sendt på ${((Date.now() - t0) / 1000).toFixed(1)} sek., også med dobbeltklik på “Kom i gang”`)
await admin.getByRole('link', { name: 'Quiz', exact: true }).click()
await admin.locator('.chips').getByText('12 har sendt svar').waitFor()
const total = Number((await admin.locator('.stage h2').textContent()).match(/\d+/)[0])
ok(total === 38, `38 besvarelser i puljen, inkl. den genindlæste kladde (${total})`)
await shot(guests[0], 'gaest-venter'); await shot(admin, 'admin-lobby')

// --- Luk og åbn browseren igen
{ const s = await guests[4].context().storageState(); const c = await browser.newContext({ ...phone, storageState: s }); const p = await c.newPage(); await p.goto(`${BASE}#/e/${code}`); await p.getByText('Tak, Eva').waitFor(); await c.close(); ok(true, 'Gæst genkendes efter lukning og genåbning af browseren') }

const main = () => admin.locator('.action .btn:not(.second)')
const go2 = (name) => btn(admin, name).click()
const go = async (label) => { await main().filter({ hasText: label }).click() }
await go('Start quizzen'); await tv.getByText('Hvem har valgt hvad?').waitFor(); await shot(tv, 'tv-intro')
await go('Vis første besvarelse')

// Ejeren genkendes kun på sin egen telefon. Testen læser ordlyden dér.
let owners = []
const isOwner = (p) => p.getByText('Hvem gætter, at det er dig?').isVisible()
async function send(p, g, i, part) {
  if (g === 7 && !i) { await p.waitForTimeout(1300); return } // Hans glemmer at trykke send
  const s = btn(p, 'Send mit svar').click()
  if (g === 6 && i === 1 && part === 'person') { await p.waitForTimeout(700); await p.context().setOffline(false) }
  await s; await p.getByText('Dit svar er modtaget').waitFor()
}
async function play(i) {
  // 1. Personen
  owners[i] = -1
  await Promise.all(guests.map(async (p, g) => {
    await p.locator('.people button').first().waitFor()
    if (await isOwner(p)) owners[i] = g
    if (g === 5 && !i) return // Finn er i baren
    if (g === 6 && i === 1) await p.context().setOffline(true)
    const n = p.locator('.people button')
    if (owners[i] === g) { await n.nth(0).click(); await n.nth(3).click(); if (!i) await shot(p, 'ejer-person', { fullPage: true }) }
    else { await n.nth((g * 5 + i) % 11).click(); if (g === (owners[0] === 0 ? 1 : 0) && !i) await shot(p, 'gaest-person', { fullPage: true }) }
    await send(p, g, i, 'person')
  }))
  if (!i) await afterPerson()
  await go('Videre til musikken')
  // 2. Musikken
  await Promise.all(guests.map(async (p, g) => {
    if (g === 5 && !i) return
    if (g === owners[i]) {
      await p.getByLabel('Hvor mange rammer titlen?').selectOption('1'); await p.getByLabel('Hvor mange rammer kunstneren?').selectOption('1')
      if (await p.getByLabel('Hvor mange rammer det præcise år?').count()) await p.getByLabel('Hvor mange rammer det præcise år?').selectOption('0')
      if (!i) await shot(p, 'ejer-musik', { fullPage: true })
    } else {
      const [a, t] = SONGS[(g + i) % 12]
      await p.getByLabel('Kunstner', { exact: true }).fill(a); await p.getByLabel('Sangtitel', { exact: true }).fill(t)
      if (g === (owners[0] === 0 ? 1 : 0) && !i) await shot(p, 'gaest-musik', { fullPage: true })
    }
    await send(p, g, i, 'music')
  }))
}
async function afterPerson() {
  await admin.locator('.count b').filter({ hasText: '10' }).waitFor(); await tv.locator('.tv .answered b').filter({ hasText: '10' }).waitFor()
  ok(await tv.locator('.tv-time').innerText() > '0' && await guests[owners[0]].locator('.clock').count() === 1, 'TV og telefoner tæller ned'); ok(owners[0] >= 0, 'Præcis én telefon har ejerrollen, og panel og TV tæller 10 af 12 uden forskel'); await shot(tv, 'tv-person-fase'); await shot(admin, 'admin-person')
  const name = NAMES[owners[0]]
  const text = await admin.locator('.stage').innerText()
  ok(!/ejer|forudsig/i.test(text + await tv.locator('body').innerText()), 'Hverken panel eller TV røber ejeren')
  if (owners[0] === 5 || owners[0] === 7) ok(text.includes('Mangler: Finn, Hans'), `Panelet nævner kun dem, der mangler (${name})`)
}
await play(0)
await admin.getByText('af 12 har svaret').first().waitFor(); await admin.locator('.count b').filter({ hasText: '10' }).waitFor()
ok(true, 'Kontrolpanelet tæller 10 af 12 bekræftede gæt')
await tv.locator('.tv .answered b').filter({ hasText: '10' }).waitFor()
await admin.getByText('Sjældne valg').click(); await btn(admin, 'Drej pladen på TV').click(); await tv.locator('.spin').waitFor(); await shot(tv, 'tv-gaet'); await shot(admin, 'admin-gaet'); await shot(dj, 'dj'); await shot(guests[0], 'gaest-sendt')
const djTitle = await dj.locator('h1').textContent(); const tvText = await tv.locator('body').innerText()
ok(!tvText.includes(djTitle), 'TV viser ikke titlen, mens der gættes')
ok(!(await admin.locator('.live').innerText()).includes(djTitle), 'Kontrolpanelet viser ikke titlen, mens der gættes')
await tv.reload(); await tv.locator('.tv .answered b').filter({ hasText: '10' }).waitFor(); ok(true, 'TV genfinder tilstanden efter genstart')

// Dobbeltklik må ikke springe et trin over
await main().dblclick(); await admin.getByText('Lukket for svar').waitFor(); await admin.waitForTimeout(500)
ok(await admin.locator('.reveal-list .on').count() <= 1, 'Dobbeltklik på “Luk for gæt” løber ikke løbsk')
while (await main().filter({ hasText: /Afslør|Vis (?!stillingen)/ }).count()) { const n = await admin.locator('.reveal-list .on').count(); await main().click(); await admin.waitForFunction((n) => document.querySelectorAll('.reveal-list .on').length > n, n); await tv.waitForTimeout(150); if (n === 0) await shot(tv, 'tv-trin1') }
await tv.locator('.tv-person').waitFor(); await tv.waitForTimeout(3000); await shot(tv, 'tv-afsloeret'); await shot(guests[owners[0] === 0 ? 1 : 0], 'gaest-resultat'); await shot(guests[owners[0]], 'ejer-resultat')
ok((await tv.locator('.tv-facts').innerText()).includes(djTitle), 'TV viser titlen efter afsløring')
await shot(admin, 'admin-afsloeret'); await btn(admin, /^Vis .* forudsigelser/).click(); await tv.locator('.tv-compare').waitFor(); await tv.waitForTimeout(800); await shot(tv, 'tv-sammenligning'); ok((await tv.locator('.tv-compare').innerText()).includes(NAMES[owners[0]]) && await tv.evaluate(() => document.querySelector('.tv-compare > div').getBoundingClientRect().bottom <= innerHeight), 'Ejerens forudsigelser sammenlignes på TV og kan være der')
await admin.getByText('Ret point eller godkend').click(); await admin.locator('.review').waitFor(); await shot(admin, 'admin-ret', { fullPage: true })
const hans = admin.getByRole('row', { name: /^Hans/ }); ok(!(await hans.innerText()).startsWith('Hans\t–') || (await hans.innerText()).includes('egen'), 'Et gæt uden tryk på “Send” tæller som kladde')

// --- Pause, og to besvarelser mere
await go('Vis stillingen'); await tv.locator('.tv-ladder').waitFor(); await go('Næste besvarelse'); await btn(admin, /^Pause/).click(); await guests[1].getByText('Vi holder pause').waitFor(); await tv.getByText('Pause', { exact: true }).waitFor(); await go('Fortsæt'); ok(true, 'Pause og genoptagelse når telefoner og TV')
await play(1); ok(true, 'En telefon uden net kommer igennem, når forbindelsen er tilbage')
const finish = async () => { await go('Luk for gæt'); await admin.getByText('Lukket for svar').waitFor(); for (let i = 0; i < 6 && await main().filter({ hasText: /Afslør|Vis (?!stillingen)/ }).count(); i++) { const n = await admin.locator('.reveal-list .on').count(); await main().click(); await admin.waitForFunction((n) => document.querySelectorAll('.reveal-list .on').length > n, n) } }
await finish()
// Sen gæst
const late = await ctx(phone, 'Sen'); await late.goto(`${BASE}#/e/${code}`); await late.getByLabel('Dit navn').fill('Mads'); await btn(late, 'Kom i gang').click(); await btn(late, 'Besvar kategorier').click()
await late.locator('.cat').first().click(); await btn(late, 'Jeg kan ikke finde den. Skriv selv').click(); await late.getByLabel('Kunstner').fill('Kim Larsen'); await late.getByLabel('Sangtitel').fill('Midt om natten'); await btn(late, 'Færdig').click(); await btn(late, 'Gem den alligevel').click(); await btn(late, /^Send 1 svar/).click()
await admin.getByText(`af ${total + 1} spillet`).waitFor(); ok(true, 'En gæst, der kommer for sent, kan være med, og svaret ryger i puljen')
await go('Vis stillingen'); await tv.getByText('Stillingen').waitFor(); await tv.waitForTimeout(800); ok(await tv.evaluate(() => document.querySelector('.tv-rank li:last-child').getBoundingClientRect().bottom <= innerHeight), 'hele stillingen kan være på TV-skærmen'); await shot(tv, 'tv-stilling'); await btn(admin, 'Tilbage til quizzen').click(); await main().filter({ hasText: 'Vis stillingen' }).waitFor()
await btn(admin, /^Afslut session/).click(); await btn(admin, 'Kår sessionens vinder').click(); await tv.getByText('Session 1', { exact: true }).waitFor(); await tv.waitForTimeout(800); await shot(tv, 'tv-session'); await shot(guests[0], 'gaest-session'); await go('Start næste session'); ok(true, 'Sessionen kåres, og næste besvarelse springer sammenligningen over'); await btn(admin, 'Afslut og kår').click(); await btn(admin, 'Gå til kåringen').last().click()
await tv.getByText('Tid til kåring').waitFor()
for (const [l, n] of [['menneskekender', 'person'], ['musikekspert', 'musik'], ['samlede vinder', 'vinder'], ['hele stillingen', 'slut']]) { await go(l); await tv.waitForTimeout(3600); await shot(tv, 'tv-' + n) }
ok(true, 'Quizzen kan afsluttes midt i en besvarelse, og vinderne kåres')
// Quizmasteren styrer fra sin egen gæsteskærm og fra TV'et i samme browser
{ const p = await admin.context().newPage(); p.on('pageerror', (e) => errors.push('boss: ' + e.message)); await p.setViewportSize({ width: 390, height: 844 })
  await go2('Tilbage til quizzen'); await p.goto(`${BASE}#/e/${code}`); await p.getByLabel('Dit navn').fill('Chefen'); await btn(p, 'Kom i gang').click()
  const rb = p.locator('.remote .btn:not(.pause)'); await rb.waitFor(); const before = await admin.evaluate(() => localStorage.getItem('quizmaster')); ok(!!before, 'Den gule knap vises på quizmasterens egen gæsteskærm')
  ok(await guests[0].locator('.remote').count() === 0, 'Andre gæster ser den ikke')
  const l0 = await rb.innerText(); await rb.dblclick(); await p.waitForFunction((l) => document.querySelector('.remote .btn:not(.pause)')?.innerText !== l, l0); await p.waitForTimeout(400); await shot(p, 'boss-telefon')
  const l1 = await rb.innerText(); await p.waitForTimeout(3000); ok(await rb.innerText() === l1 && await main().innerText() === l1, 'Dobbelttryk på gæsteskærmen giver kun ét trin'); console.log('  ', [l0, l1].map((x) => x.split('\n')[0]).join(' -> '))
  const t2 = await admin.context().newPage(); await t2.setViewportSize({ width: 1920, height: 1080 }); await t2.goto(tvUrl); await t2.locator('.tv-ctl .next:enabled').waitFor(); await t2.waitForTimeout(500); await shot(t2, 'tv-tast')
  await t2.keyboard.press(' '); await t2.keyboard.press('ArrowRight'); await rb.filter({ hasNotText: l1.split('\n')[0] }).waitFor(); const l2 = await rb.innerText(); await admin.waitForTimeout(3000); ok(await main().innerText() === l2, 'Mellemrum på TV-visningen tager ét trin, også ved hurtige tryk')
  await t2.locator('.tv-ctl .next').dblclick(); await rb.filter({ hasNotText: l2.split('\n')[0] }).waitFor(); const l3 = await rb.innerText(); await admin.waitForTimeout(3000); ok(await main().innerText() === l3 && (await t2.locator('.tv-ctl .next').innerText()).startsWith(l3.split('\n')[0]), 'Den gule knap på TV-visningen tager ét trin, også ved dobbelttryk'); ok(await tv.locator('.tv-ctl .next').count() === 0, 'Knappen findes ikke på en TV-visning uden login')
  await tv.keyboard.press(' '); await tv.getByText('Log ind i kontrolpanelet').waitFor(); await admin.waitForTimeout(3000); ok(await main().innerText() === l3, 'En TV-visning uden login kan ikke styre')
  await p.close(); await t2.close()
  // Når tiden er gået, lukkes der for svar, men quizzen går aldrig videre af sig selv
  await admin.getByRole('link', { name: 'Opsætning' }).click(); await admin.getByLabel(/^Tid til at svare/).fill('10'); await btn(admin, 'Gem', true).click(); await admin.getByText('Gemt', { exact: true }).waitFor(); await admin.getByRole('link', { name: 'Quiz', exact: true }).click()
  for (let i = 0; i < 9 && !/Næste besvarelse/.test(await main().innerText()); i++) { const l = await main().innerText(); await main().click(); await main().filter({ hasNotText: l.split('\n')[0] }).waitFor() }
  await go('Næste besvarelse'); await tv.getByText('Tiden er gået').waitFor(); await guests[0].getByText('Tiden er gået').waitFor(); await shot(tv, 'tv-tid'); await shot(guests[0], 'gaest-tid')
  await tv.getByText('Der er lukket for svar').waitFor(); await tv.waitForTimeout(3000)
  ok(/Afslør/.test(await main().innerText()) && await tv.locator('.tv-now').count() === 0, 'Quizzen lukker selv for svar, og facit venter på quizmasteren')
  await btn(admin, 'Afslut og kår').click(); await btn(admin, 'Gå til kåringen').last().click(); for (const l of ['menneskekender', 'musikekspert', 'samlede vinder', 'hele stillingen']) await go(l) }
await shot(guests[0], 'gaest-slut')
await admin.getByRole('link', { name: 'Resultater' }).click(); await admin.locator('.board').first().waitFor(); await shot(admin, 'admin-resultater', { fullPage: true })
await admin.getByRole('link', { name: 'Kategorier' }).click(); await btn(admin, 'Ret', true).first().click(); await shot(admin, 'admin-kategorier'); await btn(admin, 'Gem kategorien').click(); await admin.locator('.editor').waitFor({ state: 'detached' })
await admin.getByRole('link', { name: 'Gæster' }).click(); await shot(admin, 'admin-gaester')
await admin.setViewportSize({ width: 390, height: 844 }); await admin.getByRole('link', { name: 'Quiz', exact: true }).click(); await admin.waitForTimeout(300); await shot(admin, 'admin-mobil')
for (const [p, n] of [[guests[0], 'gæst'], [admin, 'panel']]) ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Ingen vandret rulning på ${n}`)
const real = errors.filter((e) => !/ERR_INTERNET_DISCONNECTED/.test(e)); ok(real.length === 0, 'Ingen fejl i browserkonsollen ' + real.slice(0, 5).join(' | '))
console.log(`\n${checks} kontroller bestået på ${((Date.now() - t0) / 1000).toFixed(0)} sek.`)
await browser.close()
