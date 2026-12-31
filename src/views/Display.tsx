import { QRCodeSVG } from 'qrcode.react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ASK, LABEL, appUrl, fmtScore, list, primaryAction } from '../lib/logic'
import { adminSession, useNext, useNextKey } from '../lib/remote'
import type { AdminState, DisplayState, Entry, Standing } from '../lib/types'
import { useCountdown, useFresh, useLive, useTimeUp, useWakeLock } from '../lib/useLive'
import { Answered, Award, Vinyl } from '../ui/bits'

export function Display({ token }: { token: string }) {
  const { state, error, offline, offset, refresh } = useLive<DisplayState>('display_state', { p_token: token }, ['flow', 'guests', 'guess'])
  const [full, setFull] = useState(false)
  const [boss] = useState(adminSession)
  const { next, busy, msg } = useNext(state?.event.id)
  const fresh = useFresh(state?.entry)
  useNextKey(useCallback(() => { if (!fresh) void next().then(refresh) }, [next, refresh, fresh]))
  useTimeUp(state?.event, state?.entry, offset, refresh)
  useWakeLock()
  useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f) }, [])
  if (error) return <main className="tv"><div className="tv-center"><Vinyl /><h1>Linket virker ikke</h1><p className="lede">Åbn TV-visningen igen fra kontrolpanelet.</p></div></main>
  return <main className="tv">
    {state ? <Scene s={state} offset={offset} /> : <div className="tv-center"><Vinyl spin /></div>}
    <div className="tv-ctl">{!full && document.fullscreenEnabled && <button onClick={(e) => { e.currentTarget.blur(); void document.documentElement.requestFullscreen().catch(() => {}) }}>Fuld skærm</button>}
      {boss && state && <NextButton session={boss} event={state.event.id} version={state.event.version} busy={busy || fresh} next={next} refresh={refresh} />}</div>
    {msg && <span className="tv-key" role="status">{msg}</span>}
    {offline && <span className="tv-off">Venter på forbindelse</span>}
    {/* tv.js måler, om der er tekst på skærmen. Navnet her gør, at en scene med få ord aldrig tages for en tom skærm. */}
    <p className="tv-name">Musikquizzen er i gang på skærmen</p>
    {state?.event.is_demo && <span className="tv-demo">Demo</span>}
  </main>
}

/** Vises kun, når quizmasteren er logget ind i samme browser. Teksten er den samme som i panelet og røber intet. */
function NextButton({ session, event, version, busy, next, refresh }: { session: string; event: string; version: number; busy: boolean; next: ReturnType<typeof useNext>['next']; refresh: () => Promise<void> }) {
  const { state: s, error, refresh: again } = useLive<AdminState>('admin_state', { p_session: session, p_event: event }, ['flow', 'guests', 'guess'])
  useEffect(() => { void again() }, [version, again])
  const step = s && !error ? primaryAction(s) : null
  if (!s || !step) return null
  return <button className="next" disabled={busy} onClick={(e) => { e.currentTarget.blur(); void next({ version: s.event.version, step }).then(() => Promise.all([refresh(), again()])) }}>{step.label} ›</button>
}

const some = (n: number | undefined, one: string, more: string) => `${n ?? 0} ${n === 1 ? one : more}`

function Scene({ s, offset }: { s: DisplayState; offset: number }) {
  const { event: ev, entry } = s; const percent = ev.ranking === 'percent'
  if (ev.paused && !(ev.screen === 'entry' && entry?.phase === 'guessing' && entry.remaining_ms != null)) return <div className="tv-center" key="pause"><Vinyl /><h1>Pause</h1><p className="lede">Fyld glassene. Vi fortsætter om lidt.</p></div>
  if (ev.screen === 'entry' && entry && s.review) return <CompareScene key="compare" s={s} />
  if (ev.screen === 'entry' && entry) return <EntryScene key={entry.id} s={s} e={entry} offset={offset} />
  if (ev.screen === 'round_intro') return <div className="tv-center" key="intro"><Vinyl spin /><h1>{s.queue?.kind === 'round' ? s.queue.title : 'Hvem har valgt hvad?'}</h1>
    <p className="lede">{s.queue?.kind === 'round' ? some(s.queue.total, 'bekendelse', 'bekendelser') : `${some(s.queue?.total, 'bekendelse', 'bekendelser')} fra ${some(s.queue?.people, 'gæst', 'gæster')} i ${some(s.queue?.categories, 'kategori', 'kategorier')}`}</p></div>
  if (ev.screen === 'round_done') return <div className="tv-center" key="done"><Vinyl /><h1>{s.queue?.kind === 'round' ? 'Runden er slut' : 'Alle bekendelser er afsløret'}</h1><p className="lede">Hvad overraskede jer mest?</p></div>
  if (ev.screen === 'scoreboard' && s.standings) return <Ladder key={'board' + s.pool.played} event={ev.id} played={s.pool.played} rows={s.standings} percent={percent} />
  if (ev.screen === 'session' && s.session) { const w = s.session.winners; return <BoardScene key="session" over={`Session ${s.session.no}`} title={w.length ? `${list(w.map((x) => x.name))} vinder` : 'Sessionen er slut'} rows={s.session.standings} percent={percent} /> }
  if (ev.screen === 'finale') {
    if (ev.finale_step >= 4 && s.standings) return <BoardScene key="final" title="Tak for i aften" rows={s.standings} percent={percent} />
    return <div className="tv-center" key={'f' + ev.finale_step}>{ev.finale_step ? <><Vinyl spin className="gold" /><Award step={ev.finale_step} finale={s.finale} percent={percent} /></> : <><Vinyl spin /><h1>Tid til kåring</h1></>}</div>
  }
  const url = appUrl(`#/e/${ev.code}`)
  return <div className="tv-lobby" key="lobby"><div><p className="over">{ev.subtitle}</p><h1>{ev.headline}</h1><p className="tv-scan">{ev.status === 'finished' ? 'Tak for i aften' : 'Scan koden'}</p></div>
    {/* Kun pladen drejer. Koden ligger stille og ret op og ned oven på etiketten, så den altid kan scannes. */}
    <div className="tv-disc"><Vinyl spin />{ev.status !== 'finished' && <div className="tv-qr"><QRCodeSVG value={url} level="L" size={420} bgColor="#f6ecd9" fgColor="#0b1230" marginSize={0} /></div>}</div></div>
}

/** Skruer ned for skriften, til teksten kan være på skærmen. Lange anekdoter og lange ord må aldrig blive klippet. */
function useFit(dep: string) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return
    const fit = () => { let k = 1; el.style.fontSize = '1em'; while (k > 0.4 && (el.offsetHeight > el.parentElement!.clientHeight || el.scrollWidth > el.clientWidth + 1)) { k -= 0.04; el.style.fontSize = k + 'em' } }
    fit(); void document.fonts?.ready.then(fit)
    window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit)
  }, [dep])
  return ref
}

/** Kun plads, navn og score. Fordelingen på musik, person og egne sange står i panelet og på telefonerne. */
function BoardScene({ rows, percent, title, over }: { rows: Standing[]; percent: boolean; title: string; over?: string }) {
  const fit = useFit(title + rows.length); const two = rows.length > 6
  return <div className="tv-board"><div ref={fit}>{over && <p className="over">{over}</p>}<h1>{title}</h1>
    {rows.some((r) => r.total_max > 0) ? <ol className={`tv-rank ${two ? 'two' : ''}`} style={{ gridTemplateRows: `repeat(${two ? Math.ceil(rows.length / 2) : rows.length}, auto)` }}>
      {rows.map((r) => <li key={r.id} className={r.rank === 1 && r.score ? 'first' : ''}><i>{r.rank}</i><span>{r.name}</span><b>{percent ? fmtScore(r.score) : r.total}</b></li>)}</ol>
      : <p className="lede">Stillingen kommer efter den første sang.</p>}</div></div>
}
interface Seen { played: number; rows: { id: string; rank: number; score: number; total: number }[]; before: Seen['rows'] | null }
/** Stillingen, sidst den blev vist. TV'et husker den selv, også efter en genindlæsning, så man kan se, hvem der rykker. */
function recall(event: string, played: number): Seen['rows'] | null {
  try {
    const x = JSON.parse(localStorage.getItem('stilling:' + event) ?? 'null') as Seen | null
    return !x || x.played > played ? null : x.played === played ? x.before : x.rows
  } catch { return null }
}
const HOLD = 1600

/** Stillingen mellem sangene: først som den var, så rykker navnene på plads, og førerpladsen fejres. */
function Ladder({ event, played, rows, percent }: { event: string; played: number; rows: Standing[]; percent: boolean }) {
  const [old] = useState(() => recall(event, played)); const [moved, setMoved] = useState(!old)
  const fit = useFit('stilling' + rows.length); const list_ = useRef<HTMLOListElement>(null)
  const two = rows.length > 6; const was = (id: string) => old?.find((x) => x.id === id)
  useEffect(() => {
    try { localStorage.setItem('stilling:' + event, JSON.stringify({ played, before: old, rows: rows.map(({ id, rank, score, total }) => ({ id, rank, score, total })) } satisfies Seen)) } catch { /* så vises den uden bevægelse næste gang */ }
  }, [event, played, rows, old])
  useLayoutEffect(() => {
    if (!old) return
    const t = window.setTimeout(() => setMoved(true), HOLD); const run: Animation[] = []
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const li = [...(list_.current?.children ?? [])] as HTMLElement[]; const at = li.map((x) => x.getBoundingClientRect())
      const place = (id: string) => { const i = old.findIndex((x) => x.id === id); return i < 0 ? old.length : i }
      const before = rows.map((r, i) => ({ i, p: place(r.id) })).sort((a, b) => a.p - b.p || a.i - b.i)
      before.forEach(({ i }, from) => { if (from !== i) run.push(li[i].animate([{ transform: `translate(${at[from].left - at[i].left}px, ${at[from].top - at[i].top}px)` }, { transform: 'none' }], { duration: 1300, delay: HOLD, fill: 'backwards', easing: 'cubic-bezier(.3,.9,.3,1)' })) })
    }
    return () => { clearTimeout(t); run.forEach((x) => x.cancel()) }
    // Kun når scenen kommer frem. Rettes et point bagefter, skifter tallene bare.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const top = rows.filter((r) => r.rank === 1 && r.score > 0); const fresh = !!old && top.some((r) => was(r.id)?.rank !== 1)
  const lead = !top.length ? '' : top.length > 3 ? `${top.length} deler førstepladsen` : top.length > 1 ? `${list(top.map((r) => r.name))} deler førstepladsen` : fresh ? `${top[0].name} overtager føringen` : `${top[0].name} fører`
  return <div className="tv-board tv-ladder">{moved && !!top.length && <div className="tv-confetti" aria-hidden="true">{Array.from({ length: 36 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 9) * 0.13}s`, animationDuration: `${2.6 + (i % 5) * 0.35}s` }} />)}</div>}
    <div ref={fit}><h1>Stillingen</h1><p className={`tv-lead ${moved ? 'on' : ''}`}>{lead || 'Første point er stadig i spil'}</p>
      <ol ref={list_} className={`tv-rank ${two ? 'two' : ''}`} style={{ gridTemplateRows: `repeat(${two ? Math.ceil(rows.length / 2) : rows.length}, auto)` }}>
        {rows.map((r, i) => { const o = was(r.id); const v = moved || !o ? r : o; const up = o ? o.rank - r.rank : 0
          return <li key={r.id} className={`${moved && r.rank === 1 && r.score ? 'first' : ''} ${up > 0 ? 'up' : ''} ${old ? '' : 'in'}`} style={old ? undefined : { animationDelay: `${(rows.length - 1 - i) * 0.14}s` }}>
            <i>{v.rank}</i><span>{r.name}</span><em>{moved && up > 0 ? `▲ ${up}` : ''}</em><b>{percent ? fmtScore(v.score) : v.total}</b></li> })}</ol></div></div>
}

function CompareScene({ s }: { s: DisplayState }) {
  const r = s.review!; const fit = useFit(JSON.stringify(r))
  const names = (ok: boolean) => r.people.filter((p) => p.points > 0 === ok).map((p) => p.name)
  return <div className="tv-center tv-compare"><div ref={fit}><h1>Så godt kender {r.owner} jer</h1>
    {r.answered ? <><p className="big"><b>{r.points}</b> af {r.possible} point</p>
      {!!names(true).length && <p className="lede">Gennemskuede {list(names(true))}</p>}
      {!!names(false).length && <p className="lede dim">Tog fejl af {list(names(false))}</p>}</> : <p className="lede">{r.owner} nåede ikke at forudsige noget</p>}</div></div>
}

/** Hvor lang tid der var fra start. Serveren sender kun fristen, så udgangspunktet huskes for hver svarfase. */
function useTotal(slot: string, left: number | null) {
  const ref = useRef<{ slot: string; total: number } | null>(null)
  if (left == null) return 0
  if (ref.current?.slot !== slot) {
    let total = 0
    try { total = Number(sessionStorage.getItem('tid:' + slot)) || 0 } catch { /* så gættes der ud fra resten */ }
    if (total < left) total = Math.ceil(left / 15) * 15
    try { sessionStorage.setItem('tid:' + slot, String(total)) } catch { /* huskes kun, til siden genindlæses */ }
    ref.current = { slot, total }
  }
  return Math.max(ref.current.total, left)
}

function EntryScene({ s, e, offset }: { s: DisplayState; e: Entry; offset: number }) {
  const v = e.shown; const guessing = e.phase === 'guessing'
  const paused = s.event.paused
  const run = useCountdown(guessing ? e.deadline : null, offset); const left = paused && e.remaining_ms != null ? Math.ceil(e.remaining_ms / 1000) : run; const total = useTotal(`${e.id}:${e.part}`, left)
  const now = e.steps[e.step - 1] as keyof typeof v | undefined
  const earlier = e.steps.slice(0, Math.max(0, e.step - 1)).filter((k) => k !== 'anecdote' && k !== 'own_year' && k !== 'extra')
  const fit = useFit(JSON.stringify([v, e.phase, e.part, e.step, s.hits]))
  const low = left != null && left <= 10
  return <div className={`tv-entry ${e.phase}`}>
    <div className="tv-disc"><Vinyl spin={s.event.music_status === 'playing'} cover={v.cover} />
      {left != null && <><svg className={`tv-ring ${low ? 'last' : ''}`} viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48.6" /><circle className="left" cx="50" cy="50" r="48.6" pathLength={100} strokeDasharray="100" strokeDashoffset={100 - (100 * left) / total} /></svg>
        <strong key={low ? left : 'tid'} className={`tv-time ${low ? 'last' : ''}`}>{left}</strong></>}</div>
    <div className="tv-text" ref={fit}>
      {now ? <><p className="over"><span aria-hidden="true">{e.category.icon} </span>{e.category.title}</p>
        <div key={now} className={now === 'person' ? 'tv-now tv-person' : 'tv-now rev'}>
          <p>{now === 'person' ? 'Bekendelsen tilhører' : now === 'extra' ? e.category.extra_guess : now === 'own_year' ? e.category.own_year_label : now === 'anecdote' ? 'Historien bag' : LABEL[now as 'title']}</p>
          {now === 'anecdote' ? <blockquote>{v.anecdote}</blockquote> : <strong>{v[now as 'title'] ?? '–'}</strong>}</div>
        {!!earlier.length && <p className="tv-facts">{earlier.map((k) => v[k as 'title']).filter((x) => x != null).join(' · ')}</p>}
        {now === 'person' && s.hits && <p className="tv-hits">{s.hits.length ? `Gættet af ${list(s.hits)}` : 'Ingen gættede det'}</p>}</>
      : <><h1><span aria-hidden="true">{e.category.icon} </span>{e.category.title}</h1>
        {v.anecdote && <blockquote>{v.anecdote}</blockquote>}
        {v.own_year && <p className="lede">{e.category.own_year_label} <strong>{v.own_year}</strong></p>}
        <p className="tv-ask">{paused ? 'Pause' : !guessing ? 'Der er lukket for svar' : left === 0 ? 'Tiden er gået' : ASK[e.part]}</p>
        {guessing && <Answered n={e.guessed} of={e.expected} />}</>}
    </div></div>
}
