import { beforeAll, describe, expect, it } from 'vitest'
import { newSession, rpc, sql, token, API } from './api'

let S = ''
beforeAll(async () => { S = await newSession() })

type Guest = { name: string; t: string; id: string }
async function party(n = 4) {
  const ev = await rpc<string>('admin_create_event', { p_session: S, p_name: 'Test ' + token().slice(0, 6), p_subtitle: '', p_date: null, p_guests: n })
  const st = await rpc('admin_state', { p_session: S, p_event: ev })
  const guests: Guest[] = []
  for (let i = 0; i < n; i++) {
    const t = token()
    const { id } = await rpc('guest_join', { p_code: st.event.code, p_name: 'Gæst ' + i, p_token: t })
    guests.push({ name: 'Gæst ' + i, t, id })
  }
  return { ev, st, guests, q: st.questions as any[] }
}
const song = (i: number) => ({ artist: ['Queen', 'ABBA', 'Björk', 'Gasolin\''][i], title: ['Bohemian Rhapsody', 'Waterloo', 'Jóga', 'Langebro'][i], year: [1975, 1974, 1997, 1971][i], anecdote: 'Historie ' + i })
async function flow(ev: string, action: string, arg: string | null = null) {
  const s = await rpc('admin_state', { p_session: S, p_event: ev })
  const r = await rpc('admin_flow', { p_session: S, p_event: ev, p_action: action, p_version: s.event.version, p_arg: arg })
  expect(r.stale).toBe(false)
  return rpc('admin_state', { p_session: S, p_event: ev })
}
/** Lukker for den svarfase, der er åben, og den næste, hvis der er en. */
async function lock(ev: string) {
  let s = await rpc('admin_state', { p_session: S, p_event: ev })
  while (s.entry.part !== s.entry.parts.at(-1)) s = await flow(ev, 'next_part')
  return flow(ev, 'lock')
}
/** Sender gæt i begge svarfaser og lukker. */
async function answerAll(ev: string, entry: string, l: [Guest, any, boolean?][]) {
  for (const [g, v, c] of l) await guess(g, entry, v, c ?? true, 'person')
  await flow(ev, 'next_part')
  for (const [g, v, c] of l) await guess(g, entry, v, c ?? true, 'music')
  return flow(ev, 'lock')
}
const revealAll = async (ev: string) => { let s: any; do s = await flow(ev, 'reveal'); while (s.entry.phase !== 'done'); return s }
async function startRound(n = 4, qi = 1) {
  const p = await party(n)
  for (let i = 0; i < n; i++) await rpc('guest_save_answer', { p_token: p.guests[i].t, p_question: p.q[qi].id, p_vals: song(i) })
  await flow(p.ev, 'start_pool')
  const s = await flow(p.ev, 'next')
  const owner = (await sql('select owner_id from quiz.entries where id=$1', [s.entry.id]))[0].owner_id as string
  const oi = p.guests.findIndex((g) => g.id === owner)
  return { ...p, s, owner, oi, correct: { ...song(oi), person: owner } }
}
const guess = (g: Guest, entry: string, vals: any, confirm = true, part = 'person') => rpc('guest_save_guess', { p_token: g.t, p_entry: entry, p_part: part, p_vals: vals, p_confirm: confirm })

const timed = async (n = 4) => {
  const p = await party(n), q = p.q[1]
  await rpc('admin_save_question', { p_session: S, p_event: p.ev, p_id: q.id, p_data: { title: 'x', config: { ...q.config, time_limit: 60 } } })
  for (let i = 0; i < Math.min(n, 4); i++) await rpc('guest_save_answer', { p_token: p.guests[i].t, p_question: q.id, p_vals: song(i) })
  await flow(p.ev, 'start_pool'); const s = await flow(p.ev, 'next')
  return { ...p, e: s.entry.id as string, state: () => rpc('admin_state', { p_session: S, p_event: p.ev }), left: (sec: number) => sql(`update quiz.entries set deadline = now() + make_interval(secs => $2) where id=$1`, [s.entry.id, sec]) }
}
const up = (ev: string) => rpc<boolean>('time_up', { p_event: ev })

describe('tekstsammenligning', () => {
  const cases: [string, string, boolean][] = [
    ['queen', 'Queen', true], ['  QUEEN! ', 'Queen', true], ['Beatels', 'The Beatles', true], ['beatles', 'The Beatles', true],
    ['bohemian rapsody', 'Bohemian Rhapsody', true], ['acdc', 'AC/DC', true], ['Simon og Garfunkel', 'Simon & Garfunkel', true],
    ['Satisfaction', "(I Can't Get No) Satisfaction", true], ['Heroes', 'Heroes - 2017 Remaster', true], ['bjork', 'Björk', true],
    ['gasolin', "Gasolin'", true], ['mo', 'MØ', true], ['Calvin Harris', 'Calvin Harris feat. Rihanna', true],
    ['1999', '1989', false], ['Blue', 'Blur', false], ['Princess', 'Prince', false], ['Madness', 'Madonna', false],
    ['ABBA', 'Aqua', false], ['a', 'ABBA', false], ['', 'ABBA', false], ['the', 'The Who', false], ['U3', 'U2', false],
    ['Jackson', 'Michael Jackson', false], ['Yesterday', 'Yellow', false],
  ]
  it.each(cases)('%s ~ %s = %s', async (g, a, want) => {
    expect((await sql('set search_path=quiz,extensions; ').then(() => sql('select quiz.text_match($1,$2) m', [g, a])))[0].m).toBe(want)
  })
})

describe('adgangsstyring', () => {
  it('ingen tabeller er tilgængelige via API', async () => {
    for (const t of ['events', 'answers', 'entries', 'participants', 'admin_account']) expect((await fetch(`${API}/${t}`)).status).toBe(404)
  })
  it('interne funktioner kan ikke kaldes', async () => {
    for (const f of ['new_session', 'random_token', 'standings', 'score_entry']) expect((await fetch(`${API}/rpc/${f}`, { method: 'POST', body: '{}' })).status).toBe(404)
  })
  it('anon har ingen rettigheder i skemaet quiz', async () => {
    const r = await sql(`select has_schema_privilege('anon','quiz','usage') s, (select bool_or(has_table_privilege('anon', c.oid, 'select')) from pg_class c join pg_namespace n on n.oid=c.relnamespace where nspname='quiz' and relkind='r') t`)
    expect(r[0]).toEqual({ s: false, t: false })
    expect((await sql(`select count(*)::int c from pg_tables where schemaname='quiz' and not rowsecurity`))[0].c).toBe(0)
  })
  it('alle administratorfunktioner afviser forkert, tomt og gæstetoken', async () => {
    const p = await party(1)
    const fns = await sql(`select proname, proargnames, proargtypes::regtype[]::text[] types from pg_proc join pg_namespace n on n.oid=pronamespace where nspname='public' and proname like 'admin\\_%' and 'p_session' = any(proargnames) and proname <> 'admin_logout'`)
    expect(fns.length).toBeGreaterThan(18)
    const dummy: Record<string, unknown> = { uuid: p.ev, 'uuid[]': [], text: 'x', bigint: 1, integer: 1, boolean: true, date: null, jsonb: { title: 'x' } }
    for (const f of fns) for (const bad of [null, '', 'x', p.guests[0].t, p.st.event.code, p.st.event.display_token]) {
      const args = Object.fromEntries(f.proargnames.map((n: string, i: number) => [n, n === 'p_session' ? bad : dummy[f.types[i]]]))
      await expect(rpc(f.proname, args), f.proname).rejects.toThrow('NOT_ADMIN')
    }
  })
  it('gæst kan ikke læse med ukendt token eller skrive til andet arrangement', async () => {
    const a = await party(1), b = await party(1)
    await expect(rpc('guest_state', { p_token: 'x' })).rejects.toThrow('UNKNOWN_GUEST')
    await expect(rpc('guest_save_answer', { p_token: a.guests[0].t, p_question: b.q[0].id, p_vals: song(0) })).rejects.toThrow('NO_QUESTION')
  })
  it('login: forkert kode afvises og spærres efter 10 forsøg', async () => {
    await sql(`delete from quiz.login_failures`)
    await sql(`update quiz.admin_account set setup_code_hash=quiz.hash('engangskode'), password_hash=null`)
    expect((await rpc('admin_setup', { p_code: 'forkert', p_password: 'langtkodeord1' })).error).toBe('BAD_CODE')
    expect((await rpc('admin_setup', { p_code: 'engangskode', p_password: 'kort' })).error).toBe('WEAK_PASSWORD')
    const ok = await rpc('admin_setup', { p_code: 'engangskode', p_password: 'langtkodeord1' })
    expect(ok.ok).toBe(true)
    expect((await rpc('admin_setup', { p_code: 'engangskode', p_password: 'langtkodeord2' })).error).toBe('BAD_CODE')
    S = (await rpc('admin_login', { p_password: 'langtkodeord1' })).session
    for (let i = 0; i < 10; i++) expect((await rpc('admin_login', { p_password: 'nej' })).error).toBe('BAD_PASSWORD')
    expect((await rpc('admin_login', { p_password: 'langtkodeord1' })).error).toBe('TOO_MANY')
    await rpc('admin_events', { p_session: S })
    await sql(`delete from quiz.login_failures`)
  })
})

describe('besvarelser', () => {
  it('samme token giver samme gæst, og navne er unikke', async () => {
    const p = await party(1), t = token()
    const j = () => rpc('guest_join', { p_code: p.st.event.code.toLowerCase(), p_name: ' Mette  Marie ', p_token: t })
    const r = await Promise.all([j(), j(), j(), j()])
    expect(new Set(r.map((x) => x.id)).size).toBe(1)
    await expect(rpc('guest_join', { p_code: p.st.event.code, p_name: 'mette marie', p_token: token() })).rejects.toThrow('NAME_TAKEN')
  })
  it('kræver obligatoriske felter, gemmer kladder og respekterer lukning', async () => {
    const p = await party(1), g = p.guests[0]
    await expect(rpc('guest_submit', { p_token: g.t })).rejects.toThrow('TOO_FEW')
    for (const q of p.q) await rpc('guest_save_answer', { p_token: g.t, p_question: q.id, p_vals: { ...song(0), album: 'X', cover: 'javascript:alert(1)', link: 'https://evil.dk' } })
    await rpc('guest_submit', { p_token: g.t })
    const s = await rpc('guest_state', { p_token: g.t })
    expect(s.me.submitted).toBe(true); expect(s.questions[0].vals.cover).toBeUndefined(); expect(s.questions[0].vals.link).toBeUndefined()
    await rpc('admin_update_event', { p_session: S, p_event: p.ev, p_patch: { submissions_open: false } })
    await expect(rpc('guest_save_answer', { p_token: g.t, p_question: p.q[0].id, p_vals: song(0) })).rejects.toThrow('CLOSED')
  })
  it('ændring og sletning af spørgsmål ødelægger ikke svar', async () => {
    const p = await party(1), g = p.guests[0], q = p.q[1]
    await rpc('guest_save_answer', { p_token: g.t, p_question: q.id, p_vals: song(0) })
    const cfg = structuredClone(q.config); cfg.fields.year.on = false
    await rpc('admin_save_question', { p_session: S, p_event: p.ev, p_id: q.id, p_data: { title: 'Ny titel', config: cfg } })
    await rpc('admin_delete_question', { p_session: S, p_event: p.ev, p_id: q.id })
    expect((await rpc('guest_state', { p_token: g.t })).questions).toHaveLength(14)
    await rpc('admin_restore_question', { p_session: S, p_event: p.ev, p_id: q.id })
    const s = await rpc('guest_state', { p_token: g.t })
    expect(s.questions.find((x: any) => x.id === q.id).vals.year).toBe(1975)
  })
})

describe('facit er hemmeligt indtil afsløring', () => {
  it('gæst, TV og quizmaster får intet på forhånd; trin for trin bagefter', async () => {
    const p = await startRound()
    const read = async () => ({
      guest: await rpc('guest_state', { p_token: p.guests[(p.oi + 1) % 4].t }),
      own: await rpc('guest_state', { p_token: p.guests[p.oi].t }),
      tv: await rpc('display_state', { p_token: p.st.event.display_token }),
      admin: await rpc('admin_state', { p_session: S, p_event: p.ev }),
    })
    const secret = (o: any) => { const { questions: _q, ...rest } = o; return JSON.stringify(rest) }
    const f = song(p.oi)
    let r = await read()
    for (const v of Object.values(r)) {
      expect(v.entry.shown).toEqual({ anecdote: f.anecdote })
      for (const w of [f.artist, f.title, 'owner_id', 'owner_review', 'facit']) expect(secret(v)).not.toContain(w)
      expect(v.entry.cats).toEqual(['title', 'artist', 'year', 'person'])
    }
    expect(r.own.result).toBeUndefined()
    // ejerens telefon ser ud som alle andres
    expect(Object.keys(r.own).sort()).toEqual(Object.keys(r.guest).sort())
    await lock(p.ev)
    r = await read()
    for (const v of Object.values(r)) expect(secret(v)).not.toContain(f.artist)
    const seen: string[][] = []
    for (let i = 0; i < 4; i++) { await flow(p.ev, 'reveal'); r = await read(); seen.push(Object.keys(r.guest.entry.shown).sort()); if (i < 3) { expect(r.own.result.review).toBeNull(); expect(r.admin.review).toBeUndefined(); expect(r.admin.owner_review).toBeUndefined() } }
    expect(seen).toEqual([['anecdote', 'year'], ['anecdote', 'artist', 'year'], ['anecdote', 'artist', 'title', 'year'], ['anecdote', 'artist', 'person', 'title', 'year']])
    expect(r.own.result.review.owner).toBe(p.guests[p.oi].name); expect(r.guest.result.review).toBeNull()
    expect(r.guest.entry.shown.person).toBe(p.guests[p.oi].name)
  })
  it('DJ ser nummeret, men ikke personen', async () => {
    const p = await startRound()
    const d = JSON.stringify(await rpc('dj_state', { p_token: p.st.event.dj_token }))
    expect(d).toContain(song(p.oi).title); expect(d).not.toContain('Gæst'); expect(d).not.toContain(p.owner); expect(d).not.toContain('Historie')
  })
})

describe('point', () => {
  it('giver standardpoint, og gentagelser tæller ikke dobbelt', async () => {
    const p = await startRound()
    const [a, b] = p.guests.filter((_, i) => i !== p.oi)
    let s = await answerAll(p.ev, p.s.entry.id, [[a, p.correct], [b, { artist: 'Forkert', title: p.correct.title.toUpperCase(), year: p.correct.year + 1, person: a.id }, false]]) // b trykker aldrig send
    const v = s.event.version
    const rs = await Promise.all(Array.from({ length: 6 }, () => rpc('admin_flow', { p_session: S, p_event: p.ev, p_action: 'reveal', p_version: v })))
    expect(rs.filter((x) => !x.stale)).toHaveLength(1)
    s = await revealAll(p.ev)
    const pt = (n: string) => s.standings.find((x: any) => x.name === n)
    expect(pt(a.name)).toMatchObject({ total: 9, music: 6, person: 3, total_max: 9, rank: 1, owner_max: 0 })
    expect(pt(b.name)).toMatchObject({ total: 3, music: 3, person: 0 })
    expect(pt(p.guests[p.oi].name)).toMatchObject({ guest: 0, guest_max: 0, owner: 0, owner_max: 8 })
    const dump = () => sql('select * from quiz.scores where entry_id=$1 order by participant_id, category', [p.s.entry.id])
    const once = await dump()
    await Promise.all([1, 2, 3].map(() => sql('select quiz.score_entry($1)', [p.s.entry.id]))); expect(await dump()).toEqual(once)
    await rpc('admin_accept', { p_session: S, p_entry: p.s.entry.id, p_category: 'artist', p_text: 'Forkert', p_on: true })
    await rpc('admin_set_points', { p_session: S, p_entry: p.s.entry.id, p_guest: a.id, p_category: 'person', p_points: 0 })
    s = await rpc('admin_state', { p_session: S, p_event: p.ev })
    expect(pt(b.name).total).toBe(5); expect(pt(a.name).total).toBe(6)
    await rpc('admin_accept', { p_session: S, p_entry: p.s.entry.id, p_category: 'artist', p_text: 'forkert', p_on: false })
    await rpc('admin_set_points', { p_session: S, p_entry: p.s.entry.id, p_guest: a.id, p_category: 'person', p_points: null })
    expect(await dump()).toEqual(once)
    await expect(rpc('admin_set_points', { p_session: S, p_entry: p.s.entry.id, p_guest: p.owner, p_category: 'artist', p_points: 1 })).rejects.toThrow('BAD_ACTION')
    await rpc('admin_save_question', { p_session: S, p_event: p.ev, p_id: p.q[1].id, p_data: { title: 'x', config: { ...p.q[1].config, points: { artist: 3, title: 1, person: 5 } } } })
    s = await rpc('admin_state', { p_session: S, p_event: p.ev })
    expect(pt(a.name).total).toBe(11)
  })
  it('årstal følger tolerancen', async () => {
    const p = await party(2), q = p.q[0]; q.config.guess = ['artist', 'year', 'person']; q.config.year_tolerance = 1
    await rpc('admin_save_question', { p_session: S, p_event: p.ev, p_id: q.id, p_data: { title: 'x', config: q.config } })
    await rpc('guest_save_answer', { p_token: p.guests[0].t, p_question: q.id, p_vals: { artist: 'Toto', title: 'Africa', year: 1982 } })
    await flow(p.ev, 'start_pool'); const s0 = await flow(p.ev, 'next')
    await answerAll(p.ev, s0.entry.id, [[p.guests[1], { year: 1983 }]])
    let s = await revealAll(p.ev)
    expect(s.review.find((x: any) => x.name === 'Gæst 1').points.year).toBe(1)
    await rpc('admin_save_question', { p_session: S, p_event: p.ev, p_id: q.id, p_data: { title: 'x', config: { ...q.config, year_tolerance: 0 } } })
    s = await rpc('admin_state', { p_session: S, p_event: p.ev })
    expect(s.review.find((x: any) => x.name === 'Gæst 1').points.year).toBe(0)
  })
  it('deler førstepladser og rangerer efter andel af mulige point', async () => {
    const p = await startRound(3)
    const others = p.guests.filter((_, i) => i !== p.oi)
    await answerAll(p.ev, p.s.entry.id, [[others[0], p.correct], [others[1], p.correct], [p.guests[p.oi], { person: {}, title: 0, artist: 0, year: 0 }]])
    let s = await revealAll(p.ev)
    // En ejer, der endnu kun har været ejer, starter på feltets gennemsnit og ikke på nul.
    expect(s.standings.map((x: any) => x.score)).toEqual([1, 1, 1])
    await flow(p.ev, 'finale'); s = await flow(p.ev, 'finale_next')
    expect(s.finale.person).toHaveLength(2); expect(s.finale.total).toBeUndefined()
    const tv = await rpc('display_state', { p_token: p.st.event.display_token })
    expect(tv.standings).toBeUndefined()
  })
})

describe('forløb', () => {
  it('gæt kan ikke afgives efter lukning, i pause eller efter tidsfrist', async () => {
    const p = await startRound(); const g = p.guests[0], e = p.s.entry.id
    await flow(p.ev, 'pause'); await expect(guess(g, e, { artist: 'x' })).rejects.toThrow('GUESS_CLOSED')
    await flow(p.ev, 'resume'); await guess(g, e, { person: p.guests[1].id }); await guess(g, e, { person: p.guests[2].id, artist: 'for tidligt' })
    if (p.oi) expect((await sql('select vals from quiz.guesses where entry_id=$1', [e]))).toEqual([{ vals: { person: p.guests[2].id } }])
    await sql(`update quiz.entries set deadline = now() - interval '5 seconds' where id=$1`, [e])
    await expect(guess(g, e, { artist: 'x' })).rejects.toThrow('GUESS_CLOSED')
    await sql(`update quiz.entries set deadline = null where id=$1`, [e])
    await flow(p.ev, 'next_part'); await flow(p.ev, 'lock'); await expect(guess(g, e, { artist: 'x' })).rejects.toThrow('GUESS_CLOSED')
    await flow(p.ev, 'reopen'); await guess(g, e, { artist: 'z' }, true, 'music')
    await expect(guess(g, e, { person: g.id }, true, 'person')).rejects.toThrow('GUESS_CLOSED')
  })
  it('pause fryser nedtællingen', async () => {
    const p = await party(2), q = p.q[1]
    await rpc('admin_save_question', { p_session: S, p_event: p.ev, p_id: q.id, p_data: { title: 'x', config: { ...q.config, time_limit: 60 } } })
    await rpc('guest_save_answer', { p_token: p.guests[0].t, p_question: q.id, p_vals: song(0) })
    await flow(p.ev, 'start_pool'); let s = await flow(p.ev, 'next'); expect(s.entry.deadline).toBeTruthy()
    s = await flow(p.ev, 'pause'); expect(s.entry.deadline).toBeNull(); expect(s.entry.remaining_ms).toBeGreaterThan(55000)
    s = await flow(p.ev, 'resume'); expect(new Date(s.entry.deadline).getTime() - Date.now()).toBeGreaterThan(50000)
  })
  it('når tiden er gået, tages præcis ét trin, uanset hvor mange der melder det', async () => {
    const p = await timed(12); const v0 = (await p.state()).event.version
    expect(await up(p.ev)).toBe(false) // for tidligt
    await p.left(-1); expect(await up(p.ev)).toBe(false) // valg, der ikke er sendt, kan stadig nå ind
    await p.left(-3); const r = await Promise.all(Array.from({ length: 30 }, () => up(p.ev)))
    expect(r.filter(Boolean)).toHaveLength(1)
    let s = await p.state(); expect(s.event.version).toBe(v0 + 1); expect(s.entry.part).toBe('music'); expect(s.entry.phase).toBe('guessing')
    expect(new Date(s.entry.deadline).getTime() - Date.now()).toBeGreaterThan(57000)
    await p.left(-3); expect((await Promise.all(Array.from({ length: 30 }, () => up(p.ev)))).filter(Boolean)).toHaveLength(1)
    s = await p.state(); expect(s.entry.phase).toBe('locked'); expect(s.entry.step).toBe(0)
    expect(await up(p.ev)).toBe(false); expect((await p.state()).entry.phase).toBe('locked') // facit venter på quizmasteren
  })
  it('et tryk i samme øjeblik, som tiden går, springer aldrig et trin over', async () => {
    const p = await timed()
    for (let i = 0; i < 12; i++) {
      await sql(`update quiz.entries set part = 1, phase = 'guessing' where id=$1`, [p.e]); await p.left(-3)
      const v = (await p.state()).event.version
      const press = () => rpc('admin_flow', { p_session: S, p_event: p.ev, p_action: 'next_part', p_version: v, p_arg: null })
      const r = await Promise.all(i % 2 ? [press(), up(p.ev), up(p.ev)] : [up(p.ev), up(p.ev), press()])
      const s = await p.state(); expect(s.event.version).toBe(v + 1); expect(s.entry.part).toBe('music'); expect(s.entry.phase).toBe('guessing')
      expect(r.filter((x) => x === true || (x as any)?.stale === false)).toHaveLength(1)
    }
  })
  it('valg, der ikke er sendt, tæller med, når tiden går', async () => {
    const p = await timed(); const owner = (await sql('select owner_id from quiz.entries where id=$1', [p.e]))[0].owner_id
    const g = p.guests.find((x) => x.id !== owner)!
    await p.left(-1); await guess(g, p.e, { person: owner }, false); await p.left(-3); await up(p.ev)
    await guess(g, p.e, { title: song(p.guests.findIndex((x) => x.id === owner)).title }, false, 'music'); await p.left(-3); await up(p.ev)
    const pts = await sql('select category, points from quiz.scores where entry_id=$1 and participant_id=$2 and points > 0', [p.e, g.id])
    expect(pts.map((x: any) => x.category).sort()).toEqual(['person', 'title'])
  })
  it('pause lige ved nul holder quizzen stille, til der fortsættes', async () => {
    const p = await timed(); await p.left(0.4); await flow(p.ev, 'pause')
    await new Promise((r) => setTimeout(r, 2700)); expect(await up(p.ev)).toBe(false)
    const s = await p.state(); expect(s.entry.part).toBe('person'); expect(s.event.paused).toBe(true); expect(s.entry.remaining_ms).toBeLessThan(500)
    await flow(p.ev, 'resume'); expect(await up(p.ev)).toBe(false)
    await new Promise((r) => setTimeout(r, 2600)); expect(await up(p.ev)).toBe(true); expect((await p.state()).entry.part).toBe('music')
    await p.left(-1); await flow(p.ev, 'pause'); expect(await up(p.ev)).toBe(false); expect((await flow(p.ev, 'resume')).entry.phase).toBe('guessing')
  }, 20000)
  it('rækkefølgen er fast, spring over og tilbage virker, og sene svar kommer med', async () => {
    const p = await startRound(4)
    const order = () => sql('select id from quiz.entries where queue=$1 order by position', [p.ev]).then((r) => r.map((x) => x.id))
    const o1 = await order()
    let s = await flow(p.ev, 'skip'); expect(s.entry.id).toBe(o1[1])
    s = await flow(p.ev, 'prev'); expect(s.entry.id).toBe(o1[0]); expect(s.entry.phase).toBe('guessing')
    const t = token(); await rpc('guest_join', { p_code: p.st.event.code, p_name: 'Sen gæst', p_token: t })
    await rpc('guest_save_answer', { p_token: t, p_question: p.q[1].id, p_vals: song(0) })
    const seen: string[] = []
    while (s.event.screen === 'entry') { seen.push(s.entry.id); s = await lock(p.ev); while (s.entry.phase !== 'done') s = await flow(p.ev, 'reveal'); s = await flow(p.ev, 'next') }
    const o2 = await order()
    expect(o2[0]).toBe(o1[0]); expect(o2).toEqual(expect.arrayContaining(o1)); expect(seen).toEqual(o2); expect(o2).toHaveLength(5)
    expect(s.event.screen).toBe('round_done')
  })
  it('ulovlige trin afvises', async () => {
    const p = await startRound()
    for (const a of ['next', 'lock', 'compare', 'end_session', 'reveal', 'reopen', 'resume', 'finale_next', 'vrøvl']) await expect(flow(p.ev, a), a).rejects.toThrow('BAD_ACTION')
  })
  it('gæst kan slettes midt i sin egen besvarelse', async () => {
    const p = await startRound(); await rpc('admin_delete_guest', { p_session: S, p_guest: p.owner })
    let s = await rpc('admin_state', { p_session: S, p_event: p.ev }); expect(s.event.screen).toBe('round_intro')
    s = await flow(p.ev, 'next'); expect(s.event.screen).toBe('entry')
  })
})

describe('blandet pulje', () => {
  it('fordeler personer og kategorier, uden samme person to gange i træk, og bruger alt én gang', async () => {
    const d = await rpc<string>('admin_create_demo', { p_session: S })
    let near = 0, cat = 0, worst = 0
    for (let r = 0; r < 25; r++) {
      await rpc('admin_reset_event', { p_session: S, p_event: d, p_scope: 'quiz', p_confirm: '' })
      await flow(d, 'start_pool')
      const o = await sql('select owner_id o, question_id q, answer_id a from quiz.entries where queue=$1 order by position', [d])
      expect(o).toHaveLength(65); expect(new Set(o.map((x) => x.a)).size).toBe(65)
      o.forEach((x, i) => { if (i && o[i - 1].o === x.o) near++; if (i && o[i - 1].q === x.q) cat++ })
      const c: Record<string, number> = {}; o.slice(0, 24).forEach((x) => (c[x.o] = (c[x.o] ?? 0) + 1))
      worst = Math.max(worst, Math.max(...Object.values(c)) - Math.min(...Object.values(c)) - (Object.keys(c).length < 12 ? -1 : 0))
    }
    console.info({ sammePersonITraek: near, sammeKategoriITraek: cat, stoersteForskelEfter24: worst })
    expect(near).toBe(0); expect(cat / 25).toBeLessThan(1.5); expect(worst).toBeLessThanOrEqual(3)
  }, 60000)
  it('nye svar blandes ind uden at røre det, der er vist, og fjernede svar ryger ud', async () => {
    const p = await startRound(4)
    const o1 = await sql('select id, answer_id from quiz.entries where queue=$1 order by position', [p.ev])
    for (const q of [2, 3, 4]) await rpc('guest_save_answer', { p_token: p.guests[0].t, p_question: p.q[q].id, p_vals: song(1) })
    const pend = await sql(`select p.id, a.question_id from quiz.entries e join quiz.answers a on a.id=e.answer_id join quiz.participants p on p.id=a.participant_id where e.queue=$1 and e.phase='pending' limit 1`, [p.ev])
    const g = p.guests.find((x) => x.id === pend[0].id)!
    await rpc('guest_save_answer', { p_token: g.t, p_question: pend[0].question_id, p_vals: {} })
    const s = await flow(p.ev, 'skip')
    expect((await sql('select id from quiz.entries where queue=$1 order by position limit 1', [p.ev]))[0].id).toBe(o1[0].id)
    expect(s.queue).toMatchObject({ kind: 'pool', total: 6, skipped: 1 })
    expect(s.entry.total).toBe(6)
  })
  it('minimum håndhæves kun, når det er obligatorisk, og ufuldstændige svar holdes ude', async () => {
    const p = await party(1), t = p.guests[0].t
    await rpc('guest_save_answer', { p_token: t, p_question: p.q[0].id, p_vals: { artist: 'Kun kunstner' } })
    await expect(rpc('guest_submit', { p_token: t })).rejects.toThrow('TOO_FEW')
    await rpc('guest_save_answer', { p_token: t, p_question: p.q[1].id, p_vals: song(0) })
    await rpc('admin_update_event', { p_session: S, p_event: p.ev, p_patch: { min_required: true } })
    await expect(rpc('guest_submit', { p_token: t })).rejects.toThrow('TOO_FEW')
    await rpc('admin_update_event', { p_session: S, p_event: p.ev, p_patch: { min_required: false } })
    await rpc('guest_submit', { p_token: t })
    const s = await rpc('admin_state', { p_session: S, p_event: p.ev })
    expect(s.guests[0].answers).toBe(1); expect(s.pool.total).toBe(1)
  })
  it('kan afsluttes midt i det hele, kåre vindere og genoptages', async () => {
    const p = await startRound(4); const g = p.guests[(p.oi + 1) % 4]
    await answerAll(p.ev, p.s.entry.id, [[g, p.correct]]); let s = await revealAll(p.ev)
    await flow(p.ev, 'next'); await flow(p.ev, 'pause'); await flow(p.ev, 'finale')
    for (let i = 0; i < 4; i++) s = await flow(p.ev, 'finale_next')
    expect(s.finale.total).toMatchObject([{ name: g.name, points: 9, max: 9, score: 1 }]); expect(s.event.status).toBe('finished')
    s = await flow(p.ev, 'hide_scoreboard'); expect(s.event).toMatchObject({ screen: 'entry', status: 'live' }); expect(s.entry.phase).toBe('guessing')
  })
  it('kategorirunder virker, og skift til puljen gentager intet', async () => {
    const p = await party(3)
    for (let i = 0; i < 3; i++) for (const q of [1, 2]) await rpc('guest_save_answer', { p_token: p.guests[i].t, p_question: p.q[q].id, p_vals: song(i) })
    await flow(p.ev, 'start_round', p.q[1].id); let s = await flow(p.ev, 'next')
    expect(s.queue).toMatchObject({ kind: 'round', total: 3 }); const first = s.entry.id
    await lock(p.ev); await revealAll(p.ev)
    await flow(p.ev, 'start_pool'); s = await flow(p.ev, 'next')
    expect(s.queue.total).toBe(5); expect(s.items.map((x: any) => x.id)).not.toContain(first)
  })
  it('privat årstal holdes adskilt fra udgivelsesåret', async () => {
    const p = await party(1), t = p.guests[0].t
    await rpc('guest_save_answer', { p_token: t, p_question: p.q[0].id, p_vals: { ...song(1), own_year: 1988 } })
    await flow(p.ev, 'start_pool'); const s = await flow(p.ev, 'next')
    expect(s.entry.shown).toEqual({ own_year: 1988, anecdote: 'Historie 1' })
  })
})

describe('demo', () => {
  it('gennemspiller hele puljen uden at røre rigtige arrangementer', async () => {
    const p = await party(2); await rpc('guest_save_answer', { p_token: p.guests[0].t, p_question: p.q[1].id, p_vals: song(0) })
    const before = await sql('select count(*)::int c from quiz.answers where event_id=$1', [p.ev])
    const d = await rpc<string>('admin_create_demo', { p_session: S }); await rpc('admin_reset_event', { p_session: S, p_event: d, p_scope: 'all', p_confirm: '' })
    await flow(d, 'start_pool'); let s = await flow(d, 'next'), n = 0
    while (s.event.screen === 'entry') { n++; s = await lock(d); while (s.entry.phase !== 'done') s = await flow(d, 'reveal'); s = await flow(d, 'next') }
    expect(n).toBe(65)
    for (const x of s.standings) { const n = s.guests.find((g: any) => g.name === x.name).answers; expect(x.guest_max).toBe((65 - n) * 9); expect(x.owned).toBe(n); expect(x.owner_max).toBeGreaterThan(n * 6) }
    expect(new Set(s.standings.map((x: any) => x.total)).size).toBeGreaterThan(4)
    await flow(d, 'finale'); for (let i = 0; i < 4; i++) s = await flow(d, 'finale_next')
    expect(s.finale.total.length).toBeGreaterThan(0)
    expect((await rpc('admin_export', { p_session: S, p_event: d })).answers).toHaveLength(65)
    await rpc('admin_reset_event', { p_session: S, p_event: d, p_scope: 'all', p_confirm: '' })
    expect(await sql('select count(*)::int c from quiz.answers where event_id=$1', [p.ev])).toEqual(before)
  }, 60000)
  it('rigtige arrangementer kræver navnet som bekræftelse', async () => {
    const p = await party(1)
    await expect(rpc('admin_reset_event', { p_session: S, p_event: p.ev, p_scope: 'all', p_confirm: '' })).rejects.toThrow('CONFIRM')
    await expect(rpc('admin_delete_event', { p_session: S, p_event: p.ev, p_confirm: 'nej' })).rejects.toThrow('CONFIRM')
    await rpc('admin_delete_event', { p_session: S, p_event: p.ev, p_confirm: p.st.event.name })
    expect(await sql('select 1 from quiz.participants where event_id=$1', [p.ev])).toHaveLength(0)
  })
})

describe('ejerrollen', () => {
  it('giver point for både positive og negative forudsigelser, og manglende gæt tæller ikke', async () => {
    const p = await startRound(4); const me = p.guests[p.oi]; const [a, b, c] = p.guests.filter((_, i) => i !== p.oi)
    // a gætter rigtigt (forudsagt), b gætter forkert (forudsagt), c gætter slet ikke på personen
    await answerAll(p.ev, p.s.entry.id, [
      [a, p.correct], [b, { ...p.correct, person: a.id, artist: 'x', year: p.correct.year + 1 }], [c, { title: 'x' }],
      [me, { person: { [a.id]: true, [b.id]: false, [c.id]: true }, title: 2, artist: 2, year: 1 }]])
    let s = await revealAll(p.ev)
    const r = s.owner_review
    expect(r.people).toEqual([{ name: a.name, predicted: true, actual: true, points: 1 }, { name: b.name, predicted: false, actual: false, points: 1 }])
    expect(r.music.map((m: any) => [m.category, m.predicted, m.actual, m.points])).toEqual([['title', 2, 2, 2], ['artist', 2, 1, 0], ['year', 1, 1, 2]]) // ét år ved siden af er ikke præcist
    expect(s.standings.find((x: any) => x.id === me.id)).toMatchObject({ owner: 6, owner_max: 8, guest_max: 0, total: 6 })
    // Rettes et svar, flytter ejerens resultat med
    await rpc('admin_accept', { p_session: S, p_entry: p.s.entry.id, p_category: 'artist', p_text: 'x', p_on: true })
    await rpc('admin_set_points', { p_session: S, p_entry: p.s.entry.id, p_guest: a.id, p_category: 'person', p_points: 0 })
    s = await rpc('admin_state', { p_session: S, p_event: p.ev })
    expect(s.owner_review.music[1]).toMatchObject({ actual: 2, points: 2 }); expect(s.owner_review.people[0]).toMatchObject({ actual: false, points: 0 })
  })
  it('forkerte forudsigelser og ugyldige værdier giver ingen point', async () => {
    const p = await startRound(3); const me = p.guests[p.oi]; const [a, b] = p.guests.filter((_, i) => i !== p.oi)
    await answerAll(p.ev, p.s.entry.id, [[a, p.correct], [b, { person: a.id }], [me, { person: { [a.id]: false, [b.id]: true, [me.id]: true, vrøvl: true }, title: 99, artist: -1, year: 'x' }]])
    const s = await revealAll(p.ev)
    expect(s.owner_review.points).toBe(0); expect(s.owner_review.possible).toBe(8)
    expect(s.owner_review.music.every((m: any) => m.predicted === null)).toBe(true); expect(s.owner_review.people).toHaveLength(2)
  })
  it('ejeren kan ikke genkendes udefra i nogen fase', async () => {
    const p = await startRound(4); const me = p.guests[p.oi]; const other = p.guests[(p.oi + 1) % 4]; const e = p.s.entry.id
    const outside = async () => JSON.stringify([await rpc('admin_state', { p_session: S, p_event: p.ev }), await rpc('display_state', { p_token: p.st.event.display_token }), await rpc('dj_state', { p_token: p.st.event.dj_token }),
      { ...(await rpc('guest_state', { p_token: other.t })), questions: 0, me: 0 }])
    const check = async (tag: string) => { const t = await outside(); for (const w of ['owner_id', 'owner_review', 'predicted', '"mine": true', '"mine":true']) expect(t, tag).not.toContain(w); return t }
    await check('start')
    // Kun ejeren har svaret: tallene må ikke afvige fra, når en anden er den eneste
    await guess(me, e, { person: { [other.id]: true } }); await check('ejer har svaret')
    let s = await rpc('admin_state', { p_session: S, p_event: p.ev }); expect(s.entry).toMatchObject({ guessed: 1, expected: 4, part: 'person' }); expect(s.waiting).toHaveLength(3); expect(s.waiting).not.toContain(me.name)
    await guess(other, e, { person: me.id })
    s = await flow(p.ev, 'next_part'); expect(s.entry).toMatchObject({ guessed: 0, part: 'music' }); expect(s.waiting).toHaveLength(4)
    const [mine, theirs] = [await rpc('guest_state', { p_token: me.t }), await rpc('guest_state', { p_token: other.t })]
    expect(mine.mine).toBe(true); expect(theirs.mine).toBe(false); expect(mine.entry).toEqual(theirs.entry); expect(mine.people).toHaveLength(theirs.people.length)
    await guess(me, e, { title: 1, artist: 1, year: 0 }, true, 'music'); await check('musik'); await flow(p.ev, 'lock'); await check('låst')
    for (let i = 0; i < 3; i++) { await flow(p.ev, 'reveal'); await check('trin ' + i) }
    const [m2, t2] = [await rpc('guest_state', { p_token: me.t }), await rpc('guest_state', { p_token: other.t })]
    expect(Object.keys(m2.result.points).sort()).toEqual(Object.keys(t2.result.points).sort())
  })
  it('begge roller låses i samme øjeblik, også når alle skriver samtidig', async () => {
    const p = await startRound(4); const e = p.s.entry.id
    const val = (g: Guest) => (g.id === p.owner ? { person: Object.fromEntries(p.guests.map((x) => [x.id, true])) } : { person: p.owner })
    const race = p.guests.flatMap((g) => Array.from({ length: 5 }, () => guess(g, e, val(g)).then(() => 'ok', (x) => x.message)))
    const done = flow(p.ev, 'next_part'); const r = await Promise.all(race); await done
    expect(r.every((x) => x === 'ok' || x === 'GUESS_CLOSED')).toBe(true)
    for (const g of p.guests) await expect(guess(g, e, val(g))).rejects.toThrow('GUESS_CLOSED')
    await flow(p.ev, 'lock')
    for (const g of p.guests) await expect(guess(g, e, { title: g.id === p.owner ? 1 : 'x' }, true, 'music')).rejects.toThrow('GUESS_CLOSED')
  })
  const together = async (n = 4) => {
    const p = await timed(n); await flow(p.ev, 'skip').catch(() => {})
    await rpc('admin_update_event', { p_session: S, p_event: p.ev, p_patch: { answer_mode: 'together' } })
    const s = await flow(p.ev, 'goto', p.e)
    const owner = (await sql('select owner_id from quiz.entries where id=$1', [p.e]))[0].owner_id as string; const oi = p.guests.findIndex((g) => g.id === owner)
    return { ...p, s, owner, oi, correct: { ...song(oi), person: owner } }
  }
  it('samlet svar: én svarfase, egen tid, ét tryk og samme point som hver for sig', async () => {
    const p = await together(4); const [a, b] = p.guests.filter((g) => g.id !== p.owner); const me = p.guests[p.oi]
    expect(p.s.entry).toMatchObject({ part: 'all', parts: ['all'], guessed: 0 }); expect(new Date(p.s.entry.deadline).getTime() - Date.now()).toBeGreaterThan(116000)
    await expect(flow(p.ev, 'next_part')).rejects.toThrow('BAD_ACTION')
    await guess(a, p.e, p.correct, true, 'all'); await guess(b, p.e, { person: a.id, title: 'forkert' }, false, 'all')
    await expect(guess(b, p.e, { person: a.id }, true, 'person')).rejects.toThrow('GUESS_CLOSED')
    await guess(me, p.e, { person: { [a.id]: true }, title: 1, artist: 1, year: 1 }, true, 'all')
    const gs = await rpc('guest_state', { p_token: b.t }); expect(gs.entry).toMatchObject({ guessed: 2, expected: 4 }); expect((await rpc('guest_state', { p_token: me.t })).entry).toEqual(gs.entry)
    // Ændres svaret, skrives alt forfra, så et felt kan slettes igen
    await guess(b, p.e, { person: a.id }, true, 'all'); expect((await sql('select vals from quiz.guesses where entry_id=$1 and participant_id=$2', [p.e, b.id]))[0].vals).toEqual({ person: a.id })
    expect((await p.state()).entry.guessed).toBe(3)
    await flow(p.ev, 'lock'); const pts = await sql('select participant_id, sum(points)::int pt, sum(possible)::int mx from quiz.scores where entry_id=$1 group by 1', [p.e]); const of = (g: Guest) => pts.find((x: any) => x.participant_id === g.id)
    expect(of(a)).toMatchObject({ pt: 9, mx: 9 }); expect(of(b)).toMatchObject({ pt: 0, mx: 9 }); expect(of(me)!.pt).toBeGreaterThan(0)
    const s = await revealAll(p.ev); expect(s.owner_review.answered).toBe(true); expect(s.owner_review.points).toBe(of(me)!.pt)
  })
  it('samlet svar: tiden lukker præcis én gang, kladder tæller med, og pause holder tiden', async () => {
    const p = await together(4); const a = p.guests.find((g) => g.id !== p.owner)!; const v = (await p.state()).event.version
    await p.left(0.5); let s = await flow(p.ev, 'pause'); expect(s.entry.remaining_ms).toBeLessThan(600); await expect(guess(a, p.e, p.correct, true, 'all')).rejects.toThrow('GUESS_CLOSED'); expect(await up(p.ev)).toBe(false); await flow(p.ev, 'resume')
    await guess(a, p.e, p.correct, false, 'all'); await p.left(-3); const r = await Promise.all(Array.from({ length: 20 }, () => up(p.ev))); expect(r.filter(Boolean)).toHaveLength(1)
    s = await p.state(); expect(s.event.version).toBe(v + 3); expect(s.entry.phase).toBe('locked'); expect(s.entry.step).toBe(0)
    expect((await sql('select sum(points)::int n from quiz.scores where entry_id=$1 and participant_id=$2', [p.e, a.id]))[0].n).toBe(9)
  })
  it('skift af svarmåde gælder først fra næste sang, og kun de to måder findes', async () => {
    const p = await timed(4); await rpc('admin_update_event', { p_session: S, p_event: p.ev, p_patch: { answer_mode: 'together' } }); expect((await p.state()).entry.parts).toEqual(['person', 'music'])
    await lock(p.ev); await revealAll(p.ev); expect((await flow(p.ev, 'next')).entry.parts).toEqual(['all'])
    await rpc('admin_update_event', { p_session: S, p_event: p.ev, p_patch: { answer_mode: 'split' } }); await lock(p.ev); await revealAll(p.ev); expect((await flow(p.ev, 'next')).entry.parts).toEqual(['person', 'music'])
    await expect(rpc('admin_update_event', { p_session: S, p_event: p.ev, p_patch: { answer_mode: 'x' } })).rejects.toThrow(); await expect(rpc('admin_update_event', { p_session: S, p_event: p.ev, p_patch: { together_seconds: 3 } })).rejects.toThrow()
    for (const [sec, ms] of [[45, 45000], ['', null]] as const) {
      const q = await timed(2); await rpc('admin_update_event', { p_session: S, p_event: q.ev, p_patch: { answer_mode: 'together', together_seconds: sec } }); await flow(q.ev, 'skip'); const d = (await flow(q.ev, 'goto', q.e)).entry.deadline
      if (ms) expect(Math.abs(new Date(d).getTime() - Date.now() - ms)).toBeLessThan(3000); else expect(d).toBeNull()
    }
  })
  it('sammenligningen vises først efter fuld afsløring og kan springes over', async () => {
    const p = await startRound(3); await lock(p.ev); await expect(flow(p.ev, 'compare')).rejects.toThrow('BAD_ACTION')
    await revealAll(p.ev); const tv = () => rpc('display_state', { p_token: p.st.event.display_token })
    expect((await tv()).review).toBeUndefined(); await flow(p.ev, 'compare'); expect((await tv()).review.owner).toBe(p.guests[p.oi].name)
    const s = await flow(p.ev, 'next'); expect(s.event.compare).toBe(false); expect((await tv()).review).toBeUndefined()
  })
  it('kategorispecifikt spørgsmål kan gættes og forudsiges', async () => {
    const p = await party(2), q = p.q[2]; q.config.fields.extra = { on: true, req: true }; q.config.guess = ['title', 'extra', 'person']; q.config.extra_guess = 'Hvilket band hader de?'
    await rpc('admin_save_question', { p_session: S, p_event: p.ev, p_id: q.id, p_data: { title: 'x', config: q.config } })
    await rpc('guest_save_answer', { p_token: p.guests[0].t, p_question: q.id, p_vals: { ...song(0), extra: 'Nickelback' } })
    await flow(p.ev, 'start_pool'); const s0 = await flow(p.ev, 'next'); expect(s0.entry.category.extra_guess).toBe('Hvilket band hader de?'); expect(JSON.stringify(s0)).not.toContain('Nickelback')
    await answerAll(p.ev, s0.entry.id, [[p.guests[1], { person: p.guests[0].id, extra: 'nickelbak' }], [p.guests[0], { person: { [p.guests[1].id]: true }, title: 0, extra: 1 }]])
    const s = await revealAll(p.ev); expect(s.standings.map((x: any) => [x.name, x.total, x.total_max])).toEqual(expect.arrayContaining([['Gæst 1', 5, 7], ['Gæst 0', 5, 5]]))
  })
})

describe('retfærdig kåring', () => {
  /** Spiller alt igennem. skill: gætter rigtigt; owner: forudsiger rigtigt. */
  async function run(answers: number[], who: (i: number) => { guess: boolean; own: boolean }) {
    const p = await party(answers.length)
    for (let i = 0; i < answers.length; i++) for (let k = 0; k < answers[i]; k++) await rpc('guest_save_answer', { p_token: p.guests[i].t, p_question: p.q[k].id, p_vals: song(i % 4) })
    await flow(p.ev, 'start_pool'); let s = await flow(p.ev, 'next')
    while (s.event.screen === 'entry') {
      const [o] = await sql('select owner_id, facit from quiz.entries where id=$1', [s.entry.id])
      const others = p.guests.map((g, i) => ({ g, i })).filter((x) => x.g.id !== o.owner_id); const right = others.filter((x) => who(x.i).guess).length
      await answerAll(p.ev, s.entry.id, p.guests.map((g, i): [Guest, any] => g.id !== o.owner_id
        ? [g, who(i).guess ? { ...o.facit, person: o.owner_id } : { person: others.find((x) => x.g.id !== g.id)!.g.id, title: 'x' }]
        : [g, { person: Object.fromEntries(others.map((x) => [x.g.id, who(x.i).guess === who(i).own])), title: who(i).own ? right : right + 1, artist: who(i).own ? right : right + 1, year: who(i).own ? right : right + 1 }]))
      await revealAll(p.ev); s = await flow(p.ev, 'next')
    }
    return { p, by: (i: number) => s.standings.find((x: any) => x.id === p.guests[i].id) }
  }
  it('antallet af egne sange giver hverken fordel eller ulempe', async () => {
    const r = await run([4, 1, 0], () => ({ guess: true, own: true }))
    expect([0, 1, 2].map((i) => r.by(i).owned)).toEqual([4, 1, 0]); expect([0, 1, 2].map((i) => r.by(i).score)).toEqual([1, 1, 1]); expect(r.by(2).rank).toBe(1)
  })
  it('man kan vinde uden egne sange, og gode forudsigelser hæver scoren', async () => {
    const r = await run([2, 2, 0, 0], (i) => ({ guess: i === 2, own: i === 0 }))
    expect(r.by(2)).toMatchObject({ rank: 1, owned: 0, owner_max: 0 }); expect(r.by(0).score).toBeGreaterThan(r.by(1).score); expect(r.by(0).owner_score).toBeGreaterThan(r.by(1).owner_score ?? 0)
  })
  it('hver session har sin egen vinder, og aftenen har sin samlede', async () => {
    const p = await startRound(4); const e1 = p.s.entry.id; const winner = p.guests[(p.oi + 1) % 4]
    await answerAll(p.ev, e1, [[winner, p.correct]]); await revealAll(p.ev)
    let s = await flow(p.ev, 'end_session'); expect(s.event.screen).toBe('session'); expect(s.session).toMatchObject({ no: 1, played: 1 }); expect(s.session.winners.map((w: any) => w.name)).toContain(winner.name)
    expect((await rpc('display_state', { p_token: p.st.event.display_token })).session.no).toBe(1); await expect(flow(p.ev, 'end_session')).rejects.toThrow('BAD_ACTION')
    s = await flow(p.ev, 'next'); expect(s.event.session_no).toBe(2); expect(s.session.played).toBe(0)
    const [o] = await sql('select owner_id, facit from quiz.entries where id=$1', [s.entry.id]); const w2 = p.guests.find((g) => g.id !== o.owner_id && g.id !== winner.id)!
    await answerAll(p.ev, s.entry.id, [[w2, { ...o.facit, person: o.owner_id }]]); s = await revealAll(p.ev)
    const total = (l: any[], n: string) => l.find((x) => x.name === n).guest
    expect(total(s.session.standings, w2.name)).toBe(9); expect(total(s.session.standings, winner.name)).toBe(0); expect(total(s.standings, winner.name)).toBe(9)
    // En besvarelse, der blev afbrudt af sessionens slutning, hører til den næste
    const cut = (await flow(p.ev, 'next')).entry.id; await flow(p.ev, 'end_session'); expect((await flow(p.ev, 'next')).entry.id).toBe(cut)
    expect((await sql('select session_no from quiz.entries where id=$1', [cut]))[0].session_no).toBe(3)
  })
})
