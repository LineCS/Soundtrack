import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, explain, rpc, rpcRetry } from '../lib/api'
import { LABEL, list, newToken } from '../lib/logic'
import type { Cat, Entry, Guess, GuestQuestion, GuestState, Vals } from '../lib/types'
import { useCountdown, useLive, useTimeUp } from '../lib/useLive'
import { Answered, Award, Board, Note, Prose, Vinyl } from '../ui/bits'
import { adminSession } from '../lib/remote'
import { playable } from '../lib/music'
import { CategoryForm, clearGone } from './CategoryForm'
import { Remote } from './Remote'

interface Info { name: string; headline: string; subtitle: string; welcome: string; date: string | null; status: string; submissions_open: boolean }
const store = { get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* privat tilstand */ } }, del: (k: string) => { try { localStorage.removeItem(k) } catch { /* */ } } }

export function Guest({ code, handover }: { code: string; handover?: string }) {
  const slot = 'gaest:' + code
  const [token, setToken] = useState<string | null>(() => handover ?? store.get(slot))
  useEffect(() => {
    if (!handover) return
    store.set(slot, handover); history.replaceState(null, '', `#/e/${code}`)
  }, [handover, slot, code])
  if (!token) return <Join code={code} onJoined={(t) => { store.set(slot, t); setToken(t) }} />
  return <Session token={token} code={code} onLost={() => { store.del(slot); setToken(null) }} />
}

function Join({ code, onJoined }: { code: string; onJoined: (t: string) => void }) {
  const [info, setInfo] = useState<Info | null>(null)
  const [name, setName] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  // Samme token genbruges ved nye forsøg, så et tabt svar aldrig giver to deltagere.
  const pending = useRef(store.get('ny:' + code) ?? newToken())
  useEffect(() => {
    let stop = false
    const load = () => rpcRetry<Info | null>('guest_event', { p_code: code }).then((i) => { if (!stop) { if (i) setInfo(i); else setErr(new ApiError('NO_EVENT').message) } }).catch((e) => { if (!stop) setErr(explain(e)) })
    void load(); return () => { stop = true }
  }, [code])
  const join = async () => {
    if (!name.trim() || busy) return
    setBusy(true); setErr(''); store.set('ny:' + code, pending.current)
    try { await rpcRetry('guest_join', { p_code: code, p_name: name, p_token: pending.current }); store.del('ny:' + code); onJoined(pending.current) } catch (e) { setErr(explain(e)); setBusy(false) }
  }
  if (!info) return <main className="phone center-page"><Vinyl spin={!err} />{err ? <><Note tone="bad">{err}</Note><a className="btn ghost" href="#/">Indtast en kode</a></> : <p className="muted">Finder arrangementet</p>}</main>
  return (
    <main className="phone">
      <header className="hero"><Vinyl spin className="hero-disc" /><h1>{info.headline}</h1><p className="sub">{info.subtitle}</p></header>
      {info.status === 'finished' ? <Note>Quizzen er slut. Tak for i aften.</Note> : (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void join() }}>
          <Prose text={info.welcome || 'Skriv dit navn, og tryk Kom i gang.'} />
          <label className="field"><span>Dit navn</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="given-name" enterKeyHint="go" placeholder="Som de andre kender dig" /></label>
          {err && <Note tone="bad">{err}</Note>}
          <button className="btn" disabled={!name.trim() || busy}>{busy ? 'Et øjeblik' : 'Kom i gang'}</button>
        </form>)}
    </main>
  )
}

type Drafts = Record<string, Vals>
/** Gemmer hver ændring på telefonen med det samme og på serveren kort efter. */
function useAnswers(token: string, state: GuestState | null, refresh: () => Promise<void>) {
  const key = 'kladde:' + token.slice(0, 16)
  const [drafts, setDrafts] = useState<Drafts>(() => { try { return JSON.parse(store.get(key) ?? '{}') as Drafts } catch { return {} } })
  const [status, setStatus] = useState<'saved' | 'saving' | 'offline'>('saved')
  const [err, setErr] = useState('')
  const ref = useRef(drafts); const busy = useRef(false); const timer = useRef(0)
  const put = useCallback((d: Drafts) => { ref.current = d; setDrafts(d); store.set(key, JSON.stringify(d)) }, [key])
  const flush = useCallback(async (): Promise<boolean> => {
    while (busy.current) await new Promise((r) => setTimeout(r, 80))
    if (!Object.keys(ref.current).length) return true
    busy.current = true
    let ok = true
    try {
      // Bliver ved, til alt er sendt, også det, der skrives undervejs. Stopper kun ved manglende forbindelse.
      for (let next = Object.entries(ref.current)[0]; next && ok; next = Object.entries(ref.current)[0]) {
        const [q, v] = next
        const drop = () => { if (ref.current[q] === v) { const rest = { ...ref.current }; delete rest[q]; put(rest) } }
        setStatus('saving')
        try {
          await rpc('guest_save_answer', { p_token: token, p_question: q, p_vals: v })
          setErr('')
          if (ref.current[q] === v) { await refresh(); drop() }
        } catch (e) {
          if (e instanceof ApiError && e.code !== 'OFFLINE') { setErr(e.message); drop() } else ok = false
        }
      }
    } finally { busy.current = false }
    setStatus(ok ? 'saved' : 'offline')
    if (!ok) { clearTimeout(timer.current); timer.current = window.setTimeout(() => void flush(), 3000) }
    return ok
  }, [token, refresh, put])
  const ready = !!state
  useEffect(() => { if (ready && Object.keys(ref.current).length) void flush() }, [ready, flush])
  useEffect(() => () => clearTimeout(timer.current), [])
  const edit = useCallback((q: string, v: Vals) => {
    put({ ...ref.current, [q]: v }); setStatus('saving')
    clearTimeout(timer.current); timer.current = window.setTimeout(() => void flush(), 700)
  }, [put, flush])
  return { vals: (q: GuestQuestion) => drafts[q.id] ?? q.vals, edit, flush, status, err }
}

function Session({ token, code, onLost }: { token: string; code: string; onLost: () => void }) {
  const { state, error, offline, refresh, offset } = useLive<GuestState>('guest_state', { p_token: token }, ['flow', 'guess'])
  const [spread] = useState(() => 400 + Math.random() * 800)
  useTimeUp(state?.event, state?.entry, offset, refresh, spread)
  const answers = useAnswers(token, state, refresh)
  const [open, setOpen] = useState<string | null>(null)
  const [mine, setMine] = useState(false)
  // Sange uden musik, som gæsten har sagt ja til at sende. De spørges der ikke om igen.
  const [silent, setSilent] = useState<string[]>([])
  const [boss] = useState(adminSession)
  const screen = state?.event.screen; const entryId = state?.entry?.id
  // Når der skal gættes, skal telefonen selv skifte tilbage, medmindre gæsten er midt i at skrive.
  const writing = useRef(false); writing.current = !!open
  useEffect(() => { if (screen === 'entry' && !writing.current) setMine(false) }, [screen, entryId])

  if (error?.code === 'UNKNOWN_GUEST') return <main className="phone center-page"><Vinyl /><Note tone="bad">Vi kan ikke længere genkende din telefon til dette arrangement.</Note><button className="btn" onClick={onLost}>Start forfra</button></main>
  if (!state) return <main className="phone center-page"><Vinyl spin /><p className="muted">{offline ? 'Ingen forbindelse. Vi prøver igen.' : 'Henter din plads'}</p></main>

  const { event: ev } = state
  const answering = mine || (ev.status === 'open' && !state.me.submitted && ev.submissions_open)
  const q = open ? state.questions.find((x) => x.id === open) : undefined
  const bar = <>{boss && !open && <Remote session={boss} event={ev.id} />}{offline && <div className="offline" role="status">Ingen forbindelse. Dine svar er gemt på telefonen.</div>}{ev.is_demo && <div className="demo-tag">Demo</div>}</>

  if (answering) {
    const live = ev.screen === 'entry' && state.entry?.phase === 'guessing'
    return <>{bar}
      {live && <button className="callout" onClick={() => { setOpen(null); setMine(false) }}>Der gættes lige nu. Tryk for at være med</button>}
      {q ? <CategoryForm key={q.id} q={q} token={token} vals={answers.vals(q)} onChange={(v) => answers.edit(q.id, v)} status={answers.status} error={answers.err} onSilent={() => setSilent((x) => [...x, q.id])} onDone={() => { void answers.flush(); setOpen(null); window.scrollTo(0, 0) }} />
        : <Overview state={state} token={token} vals={answers.vals} flush={answers.flush} saving={answers.status} err={answers.err} known={silent} onOpen={(id) => { setSilent((x) => x.filter((y) => y !== id)); setOpen(id); window.scrollTo(0, 0) }} onDone={() => { setMine(false); void refresh() }} refresh={refresh} />}
    </>
  }
  const edit = ev.submissions_open && ev.status !== 'finished' ? <button className="btn ghost" onClick={() => setMine(true)}>{state.me.submitted ? 'Ret eller tilføj svar' : 'Besvar kategorier'}</button> : null
  return <>{bar}<main className="phone play" data-code={code}>
    <Live state={state} token={token} offset={offset} edit={edit} />
  </main></>
}

function Overview({ state, token, vals, flush, saving, err, known, onOpen, onDone, refresh }: {
  state: GuestState; token: string; vals: (q: GuestQuestion) => Vals; flush: () => Promise<boolean>; saving: string; err: string; known: string[]
  onOpen: (id: string) => void; onDone: () => void; refresh: () => Promise<void>
}) {
  const { event: ev, questions: qs, me } = state
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)
  const ready = qs.filter((q) => clearGone(q, vals(q)).ready).length
  const need = Math.max(1, ev.min_required ? Math.min(ev.min_answers, qs.length) : 1)
  const goal = Math.min(Math.max(ev.recommended_answers, need), qs.length)
  const mute = (q: GuestQuestion) => !q.locked && clearGone(q, vals(q)).ready && !playable(vals(q))
  const [ask, setAsk] = useState(false)
  const quiet = qs.filter((q) => mute(q) && !known.includes(q.id))
  const send = async () => {
    if (quiet.length && !ask) { setAsk(true); return }
    setBusy(true); setMsg('')
    try { if (!(await flush())) throw new ApiError('OFFLINE'); await rpcRetry('guest_submit', { p_token: token }); await refresh(); onDone() } catch (e) { setMsg(explain(e)) } finally { setBusy(false) }
  }
  return (
    <main className="phone with-bar">
      <header className="page-head"><p className="over">Hej {me.name}</p><h1>Vælg dine kategorier</h1>
        <p className="muted">Tag dem, du har lyst til, og spring resten over. {ev.min_required ? `Du skal besvare mindst ${need}.` : `Gerne mindst ${goal}, og meget gerne flere.`}</p></header>
      <ul className="cats">{qs.map((q) => {
        const s = clearGone(q, vals(q))
        return <li key={q.id}><button className={`cat ${s.ready ? 'done' : s.any ? 'part' : ''}`} onClick={() => onOpen(q.id)}>
          <span className="ico" aria-hidden="true">{q.icon || '♪'}</span><span className="t">{q.title}</span>
          <span className="s">{s.ready ? <>{vals(q).title ?? vals(q).album ?? 'Besvaret'}{mute(q) && <em className="mute">Kan ikke spille</em>}</> : s.any ? 'Mangler lidt' : ''}</span>
        </button></li>
      })}</ul>
      <div className="bar">
        {(msg || err) && <Note tone="bad">{msg || err}</Note>}
        {ask && !!quiet.length && <Note tone="bad">{quiet.length === 1 ? `${vals(quiet[0]).title ?? 'En sang'} er ikke forbundet til Spotify og kan ikke spille.` : `${quiet.length} sange er ikke forbundet til Spotify og kan ikke spille.`} <button type="button" className="text" onClick={() => onOpen(quiet[0].id)}>Ret {quiet.length === 1 ? 'den' : 'den første'}</button></Note>}
        <div className="pips" aria-hidden="true">{Array.from({ length: goal }, (_, i) => <i key={i} className={i < ready ? 'on' : ''} />)}{ready > goal && <b>+{ready - goal}</b>}</div>
        <button className="btn" disabled={busy || ready < need} onClick={() => void send()}>{busy ? 'Sender' : ask && quiet.length ? 'Send alligevel' : !ready ? 'Vælg en kategori for at begynde' : ready < need ? `Besvar ${need - ready} mere` : me.submitted ? 'Gem og gå tilbage' : `Send ${ready === 1 ? '1 svar' : ready + ' svar'}`}</button>
        <p className="fine">{saving === 'offline' ? 'Gemt på telefonen. Sendes, når der er forbindelse.' : 'Gemmes løbende. Du kan tilføje flere, indtil der lukkes.'}</p>
      </div>
    </main>
  )
}

function Live({ state, token, offset, edit }: { state: GuestState; token: string; offset: number; edit: React.ReactNode }) {
  const { event: ev, me } = state
  const percent = ev.ranking === 'percent'
  const rest = state.entry?.phase === 'guessing' ? state.entry.remaining_ms : null
  if (ev.paused) return <Center title="Vi holder pause" text={rest != null ? `Der er ${Math.ceil(rest / 1000)} sekunder tilbage, når vi fortsætter.` : 'Skål. Telefonen vågner selv, når vi fortsætter.'} edit={edit} />
  if (ev.screen === 'entry' && state.entry) return <Guessing key={state.entry.id + state.entry.part} state={state} entry={state.entry} token={token} offset={offset} edit={edit} />
  if (ev.screen === 'round_intro') return <Center title={state.queue?.kind === 'round' ? state.queue.title : 'Nu begynder vi'} text="Lyt, gæt musikken, og find ud af, hvem der har valgt den." spin edit={edit} />
  if (ev.screen === 'round_done') return <Center title={state.queue?.kind === 'round' ? 'Runden er slut' : 'Alle bekendelser er afsløret'} text="Læg telefonen, og snak videre." edit={edit} />
  if (ev.screen === 'scoreboard' && state.standings) return <><header className="page-head"><p className="over">Stillingen lige nu</p>{state.standings.some((r) => r.id === me.id && r.total_max > 0) && <h1>Du er nr. {state.standings.find((r) => r.id === me.id)!.rank}</h1>}</header><Board rows={state.standings} me={me.id} percent={percent} />{percent && <Fair />}</>
  if (ev.screen === 'session' && state.session) { const w = state.session.winners; return <><header className="page-head"><p className="over">Session {state.session.no} er slut</p><h1>{w.length ? `${list(w.map((x) => x.name))} vinder` : 'Tak for denne gang'}</h1></header><Board rows={state.session.standings} me={me.id} percent={percent} />{percent && <Fair />}{edit}</> }
  if (ev.screen === 'finale') {
    if (ev.finale_step >= 4 && state.standings) return <><header className="page-head"><p className="over">Tak for i aften</p><h1>Den endelige stilling</h1></header><Board rows={state.standings} me={me.id} percent={percent} />{percent && <Fair />}</>
    return <div className="center-page">{ev.finale_step === 0 ? <><Vinyl spin /><h1>Så er det tid</h1><p className="muted">Se op på skærmen.</p></> : <Award step={ev.finale_step} finale={state.finale} percent={percent} />}</div>
  }
  return <Center title={ev.status === 'open' ? `Tak, ${me.name}` : 'Lige om lidt'} spin edit={edit}
    text={ev.status === 'open' ? (me.submitted ? 'Dine bekendelser er i sikre hænder. Lad siden være åben, så skifter den selv, når quizzen begynder.' : 'Du er med. Siden skifter selv, når quizzen begynder.') : 'Quizmasteren gør klar til næste del.'} />
}
export const Fair = () => <p className="fine center">Scoren er din andel af de point, du kunne få ved at gætte. Dine egne sange flytter den kun, hvis du kender de andre bedre eller dårligere, end de øvrige ejere gjorde.</p>
const Center = ({ title, text, spin, edit }: { title: string; text: string; spin?: boolean; edit?: React.ReactNode }) =>
  <div className="center-page"><Vinyl spin={spin} /><h1>{title}</h1><p className="muted">{text}</p>{edit}</div>

const OWNER_Q: Record<string, string> = { title: 'Hvor mange rammer titlen?', artist: 'Hvor mange rammer kunstneren?', year: 'Hvor mange rammer det præcise år?', album: 'Hvor mange rammer albummet?', extra: 'Hvor mange svarer rigtigt på ekstraspørgsmålet?' }
const Clock = ({ left }: { left: number }) => <p className={`clock ${left <= 10 ? 'low' : ''}`}><b>{left}</b> {left === 1 ? 'sekund' : 'sekunder'} tilbage</p>

/**
 * Én svarfase. Den, der har valgt sangen, får samme skærm, takt og kvittering som alle andre,
 * men forudsiger de andres svar i stedet for selv at gætte.
 */
function Guessing({ state, entry, token, offset, edit }: { state: GuestState; entry: Entry; token: string; offset: number; edit: React.ReactNode }) {
  const slot = `gaet:${token.slice(0, 12)}:${entry.id}:${entry.part}`
  const mine = !!state.mine; const people = state.people ?? []
  const was = !!state.guess?.confirmed.includes(entry.part)
  const [g, setG] = useState<Guess>(() => { try { return { ...(state.guess?.vals ?? {}), ...(JSON.parse(store.get(slot) ?? '{}') as Guess) } } catch { return state.guess?.vals ?? {} } })
  const [sent, setSent] = useState(was)
  const [editing, setEditing] = useState(!was)
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  const left = useCountdown(entry.deadline, offset)
  const open = entry.phase === 'guessing' && left !== 0
  const latest = useRef(g); const dirty = useRef(!was && store.get(slot) != null)
  const timer = useRef(0); const chain = useRef<Promise<unknown>>(Promise.resolve())
  const save = (v: Guess, confirm: boolean) => { const p = chain.current.then(() => rpcRetry('guest_save_guess', { p_token: token, p_entry: entry.id, p_part: entry.part, p_vals: v, p_confirm: confirm }, confirm ? 5 : 2)).then(() => { if (latest.current === v) dirty.current = false }); chain.current = p.catch(() => {}); return p }
  useEffect(() => { window.scrollTo(0, 0); return () => clearTimeout(timer.current) }, [])
  // Et valg, der ikke er nået frem, sendes med det samme efter en pause eller genindlæsning og igen, når tiden er gået.
  useEffect(() => {
    if (entry.phase !== 'guessing' || !dirty.current) return
    clearTimeout(timer.current); void save(g, false).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left === 0])
  const set = (k: Cat, v: Guess['person'] | string) => {
    const n = { ...g, [k]: v } as Guess; setG(n); latest.current = n; dirty.current = true; store.set(slot, JSON.stringify(n)); setErr('')
    // Kladden gemmes også, så et svar ikke går tabt, hvis der lukkes, før man når at trykke.
    clearTimeout(timer.current); timer.current = window.setTimeout(() => void save(n, false).catch(() => {}), k === 'person' ? 250 : 900)
  }
  const confirm = async () => {
    clearTimeout(timer.current); setBusy(true); setErr('')
    try { await save(g, true); setSent(true); setEditing(false) } catch (e) { setErr(explain(e)) } finally { setBusy(false) }
  }
  const yes = (v: Guess['person']) => typeof v === 'object' ? people.filter((p) => v[p.id]).map((p) => p.name) : []
  const show = (c: Cat, v: Guess): string => {
    if (c === 'person') return mine ? (typeof v.person === 'object' ? (yes(v.person).length ? list(yes(v.person)) : 'Ingen') : '') : people.find((p) => p.id === v.person)?.name ?? ''
    return v[c] == null || v[c] === '' ? '' : mine ? `${v[c]} af ${people.length}` : String(v[c])
  }
  const name = (c: Cat) => c === 'person' ? 'Personen' : c === 'extra' ? entry.category.extra_guess : LABEL[c]
  const cats = entry.cats.filter((c) => entry.part === 'all' || (c === 'person') === (entry.part === 'person'))
  const music = cats.filter((c) => c !== 'person'); const both = cats.includes('person') && music.length > 0

  // Musikken ligger under kanten på en telefon. Knappen fører derned først, så ingen sender uden at have set den.
  const partRef = useRef<HTMLHeadingElement>(null); const [below, setBelow] = useState(true)
  useEffect(() => {
    const el = partRef.current; if (!el || !below) return
    const o = new IntersectionObserver((x) => { if (x.some((y) => y.isIntersecting)) setBelow(false) }, { rootMargin: '0px 0px -35% 0px' })
    o.observe(el); return () => o.disconnect()
  }, [below, editing, open])
  const first = both && below && !sent

  const head = <header className="guess-head"><p className="over"><span aria-hidden="true">{entry.category.icon} </span>{entry.category.title}</p>
    {left != null && entry.phase === 'guessing' && !(open && editing) && <Clock left={left} />}
    {(entry.shown.anecdote) && <blockquote>{entry.shown.anecdote}</blockquote>}
    {entry.shown.own_year && <p className="muted">{entry.category.own_year_label} <strong>{entry.shown.own_year}</strong></p>}</header>

  if (open && editing) return <>{head}
    <form className="stack" onSubmit={(e) => { e.preventDefault(); if (first) partRef.current?.scrollIntoView({ behavior: 'smooth' }); else void confirm() }}>
      {cats.includes('person') && <fieldset className="people"><legend>{mine ? 'Hvem gætter, at det er dig?' : 'Hvem har valgt sangen?'}<small>{mine ? 'Tryk på dem, der gør. Resten er et nej.' : 'Tryk på den, du tror på.'}</small></legend>
        {people.map((p) => { const on = typeof g.person === 'object' ? !!g.person[p.id] : g.person === p.id
          return <button type="button" key={p.id} aria-pressed={on} onClick={() => set('person', mine ? { ...(typeof g.person === 'object' ? g.person : {}), [p.id]: !on } : p.id)}>{p.name}{mine && <i>{on ? 'ja' : 'nej'}</i>}</button> })}</fieldset>}
      {both && <h2 className="part" ref={partRef}>{mine ? 'Hvor mange rammer musikken?' : 'Hvilket nummer er det?'}</h2>}
      {music.map((c) => <label className="field" key={c}><span>{mine ? OWNER_Q[c] : name(c)}</span>
        {mine ? <select value={g[c as 'title'] ?? ''} onChange={(e) => set(c, e.target.value)}><option value="">Vælg antal</option>{Array.from({ length: people.length + 1 }, (_, i) => <option key={i} value={i}>{i === 0 ? 'Ingen' : i === people.length ? `Alle ${i}` : i}</option>)}</select>
          : <input value={g[c as 'title'] ?? ''} onChange={(e) => set(c, c === 'year' ? e.target.value.replace(/\D/g, '').slice(0, 4) : e.target.value)} inputMode={c === 'year' ? 'numeric' : 'text'} maxLength={120} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint={c === music.at(-1) ? 'done' : 'next'}
            onKeyDown={(e) => { if (e.key !== 'Enter') return; const all = [...e.currentTarget.form!.querySelectorAll('input')]; const n = all[all.indexOf(e.currentTarget) + 1]; e.preventDefault(); if (n) n.focus(); else e.currentTarget.blur() }} />}</label>)}
      {err && <Note tone="bad">{err}</Note>}
      <div className="sticky">{left != null && <Clock left={left} />}<button className="btn" disabled={busy}>{busy ? 'Sender' : first ? 'Videre til musikken' : sent ? 'Gem ændringen' : 'Send mit svar'}</button></div>
    </form>{!state.me.submitted && edit}</>
  if (open) return <>{head}<section className="receipt"><p className="tick">Dit svar er modtaget</p>
    <dl>{cats.map((c) => <div key={c}><dt>{name(c)}</dt><dd>{show(c, g) || 'Intet svar'}</dd></div>)}</dl>
    <Answered n={entry.guessed} of={entry.expected} />
    <button className="btn ghost" onClick={() => setEditing(true)}>Ret mit svar</button></section>{!state.me.submitted && edit}</>

  const pts = state.result?.points ?? {}; const saved = entry.phase === 'guessing' ? g : state.guess?.vals ?? {}; const review = state.result?.review
  const done = entry.phase === 'done'
  return <>{head}<section className="receipt">
    <p className="tick">{done ? (mine ? 'Det var din bekendelse' : 'Så er alt afsløret') : entry.phase === 'guessing' ? 'Tiden er gået' : 'Der er lukket for svar'}</p>
    <dl>{entry.cats.map((c) => {
      const p = pts[c]; const shown = entry.shown[c as 'artist']; const m = review?.music.find((x) => x.category === c)
      return <div key={c} className={shown == null ? '' : p ? 'hit' : 'miss'}><dt>{name(c)}</dt>
        <dd>{show(c, saved) || 'Intet svar'}{shown != null && <small>{String(shown)}</small>}{m && <span className="fine">{m.actual} ramte rigtigt</span>}
          {c === 'person' && review && <span className="fine">{review.people.filter((x) => x.actual).length} gættede dig. Du ramte {review.people.filter((x) => x.points).length} af {review.people.length} forudsigelser</span>}</dd>{p != null && <b>{p > 0 ? `+${p}` : '0'}</b>}</div>
    })}</dl>
    <p className="muted">{done ? `Du fik ${Object.values(pts).reduce<number>((a, b) => a + (b ?? 0), 0)} point.` : 'Se op på skærmen.'}</p>
  </section>{edit}</>
}
