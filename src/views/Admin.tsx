import { useCallback, useEffect, useState } from 'react'
import { ApiError, explain, rpc, rpcRetry } from '../lib/api'
import { fmtDate } from '../lib/logic'
import type { AdminState, EventRow } from '../lib/types'
import { useLive } from '../lib/useLive'
import { Note, Vinyl } from '../ui/bits'
import { AdminLive } from './AdminLive'
import { Categories } from './Categories'
import { Guests, Results, Settings } from './AdminTabs'

const KEY = 'quizmaster'
export interface Ctl { session: string; id: string; run: (f: () => Promise<unknown>) => Promise<boolean>; refresh: () => Promise<void> }

export function Admin({ id, tab }: { id?: string; tab?: string }) {
  const [session, setSession] = useState(() => { try { return localStorage.getItem(KEY) } catch { return null } })
  const login = (s: string) => { try { localStorage.setItem(KEY, s) } catch { /* */ } setSession(s) }
  const logout = useCallback(() => { try { localStorage.removeItem(KEY) } catch { /* */ } setSession(null) }, [])
  if (!session) return <Login onLogin={login} />
  return id ? <EventPage key={id} session={session} id={id} tab={tab ?? 'live'} logout={logout} /> : <Events session={session} logout={logout} />
}

function Login({ onLogin }: { onLogin: (s: string) => void }) {
  const [setup, setSetup] = useState<boolean | null>(null); const [code, setCode] = useState(''); const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('')
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  useEffect(() => { rpcRetry<{ needs_setup: boolean }>('admin_status', {}).then((r) => setSetup(r.needs_setup)).catch((e) => { setErr(explain(e)); setSetup(false) }) }, [])
  const go = async () => {
    if (setup && pw !== pw2) { setErr('De to adgangskoder er ikke ens.'); return }
    setBusy(true); setErr('')
    try {
      const r = await rpc<{ ok: boolean; error?: string; session?: string }>(setup ? 'admin_setup' : 'admin_login', setup ? { p_code: code, p_password: pw } : { p_password: pw })
      if (r.ok && r.session) onLogin(r.session); else setErr(new ApiError(r.error ?? '').message)
    } catch (e) { setErr(explain(e)) } finally { setBusy(false) }
  }
  return <main className="phone center-page"><Vinyl /><h1>Quizmaster</h1>
    <form className="stack wide" onSubmit={(e) => { e.preventDefault(); void go() }}>
      {setup && <><p className="muted">Første gang: brug engangskoden, og vælg din egen adgangskode.</p><label className="field"><span>Engangskode</span><input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" /></label></>}
      <label className="field"><span>{setup ? 'Ny adgangskode, mindst 10 tegn' : 'Adgangskode'}</span><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={setup ? 'new-password' : 'current-password'} /></label>
      {setup && <label className="field"><span>Gentag adgangskoden</span><input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" /></label>}
      {err && <Note tone="bad">{err}</Note>}
      <button className="btn" disabled={busy || !pw || setup === null}>{setup ? 'Gem og log ind' : 'Log ind'}</button>
    </form></main>
}

function Events({ session, logout }: { session: string; logout: () => void }) {
  const [rows, setRows] = useState<EventRow[] | null>(null); const [err, setErr] = useState('')
  const [name, setName] = useState(''); const [date, setDate] = useState(''); const [guests, setGuests] = useState('12'); const [sub, setSub] = useState('Soundtracket til vores liv')
  const fail = useCallback((e: unknown) => { if (e instanceof ApiError && e.code === 'NOT_ADMIN') logout(); else setErr(explain(e)) }, [logout])
  const load = useCallback(() => rpcRetry<EventRow[]>('admin_events', { p_session: session }).then(setRows).catch(fail), [session, fail])
  useEffect(() => { void load() }, [load])
  const create = async () => { try { location.hash = `#/admin/${await rpc<string>('admin_create_event', { p_session: session, p_name: name, p_subtitle: sub, p_date: date || null, p_guests: Number(guests) || 12 })}/indstillinger` } catch (e) { fail(e) } }
  const demo = async () => { try { location.hash = `#/admin/${await rpc<string>('admin_create_demo', { p_session: session })}` } catch (e) { fail(e) } }
  return <main className="desk narrow"><header className="page-head"><p className="over">Quizmaster</p><h1>Dine arrangementer</h1></header>
    {err && <Note tone="bad">{err}</Note>}
    <ul className="events">{rows?.map((e) => <li key={e.id}><a href={`#/admin/${e.id}`}><strong>{e.name}</strong><span>{e.is_demo ? 'Demo med fiktive gæster' : [fmtDate(e.date), `${e.guests} af ${e.expected_guests} gæster`].filter(Boolean).join(' · ')}</span></a></li>)}</ul>
    {rows && !rows.some((r) => r.is_demo) && <section className="panel"><h2>Prøv det af først</h2><p>Demoen har 12 fiktive gæster og 65 besvarelser. Den er helt adskilt fra dine rigtige arrangementer.</p><button className="btn ghost" onClick={() => void demo()}>Åbn demoen</button></section>}
    <details className="panel"><summary>Opret et nyt arrangement</summary><form className="stack" onSubmit={(e) => { e.preventDefault(); void create() }}>
      <label className="field"><span>Navn</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></label>
      <label className="field"><span>Undertitel<em>valgfrit</em></span><input value={sub} onChange={(e) => setSub(e.target.value)} maxLength={200} /></label>
      <div className="row"><label className="field"><span>Dato</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label><label className="field"><span>Forventede gæster</span><input type="number" min={1} max={60} value={guests} onChange={(e) => setGuests(e.target.value)} /></label></div>
      <button className="btn" disabled={!name.trim()}>Opret</button></form></details>
    <button className="text" onClick={() => { void rpc('admin_logout', { p_session: session }).catch(() => {}); logout() }}>Log ud</button></main>
}

const TABS = [['live', 'Quiz'], ['gaester', 'Gæster'], ['kategorier', 'Kategorier'], ['resultater', 'Resultater'], ['indstillinger', 'Opsætning']] as const

function EventPage({ session, id, tab, logout }: { session: string; id: string; tab: string; logout: () => void }) {
  const { state, error, offline, refresh, offset } = useLive<AdminState>('admin_state', { p_session: session, p_event: id }, ['flow', 'guests', 'guess'])
  const [err, setErr] = useState('')
  useEffect(() => { if (error?.code === 'NOT_ADMIN') logout() }, [error, logout])
  const run = useCallback(async (f: () => Promise<unknown>) => {
    setErr('')
    try { await f(); await refresh(); return true } catch (e) {
      if (e instanceof ApiError && e.code === 'NOT_ADMIN') logout(); else setErr(explain(e))
      await refresh(); return false
    }
  }, [refresh, logout])
  if (error?.code === 'NO_EVENT') return <main className="desk narrow"><Note tone="bad">Arrangementet findes ikke længere.</Note><a className="btn ghost" href="#/admin">Alle arrangementer</a></main>
  if (!state) return <main className="phone center-page"><Vinyl spin /><p className="muted">{offline ? 'Ingen forbindelse. Vi prøver igen.' : 'Henter arrangementet'}</p></main>
  const ctl: Ctl = { session, id, run, refresh }
  return <main className="desk">
    <header className="desk-head"><a className="back" href="#/admin">Arrangementer</a><h1>{state.event.name}{state.event.is_demo && <span className="tag">Demo</span>}</h1>
      <nav>{TABS.map(([k, l]) => <a key={k} href={`#/admin/${id}/${k}`} aria-current={tab === k ? 'page' : undefined}>{l}</a>)}</nav></header>
    {offline && <div className="offline" role="status">Ingen forbindelse. Tallene kan være forældede.</div>}
    {err && <Note tone="bad">{err}</Note>}
    {tab === 'live' && <AdminLive s={state} ctl={ctl} offset={offset} />}
    {tab === 'gaester' && <Guests s={state} ctl={ctl} />}
    {tab === 'kategorier' && <Categories s={state} ctl={ctl} />}
    {tab === 'resultater' && <Results s={state} ctl={ctl} />}
    {tab === 'indstillinger' && <Settings s={state} ctl={ctl} />}
  </main>
}
