import { QRCodeSVG } from 'qrcode.react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LABEL, appUrl, list, primaryAction } from '../lib/logic'
import { adminSession, useNext, useNextKey } from '../lib/remote'
import type { AdminState, DisplayState, Entry, Standing } from '../lib/types'
import { useCountdown, useLive, useWakeLock } from '../lib/useLive'
import { Award, Board, Compare, Vinyl } from '../ui/bits'

export function Display({ token }: { token: string }) {
  const { state, error, offline, offset, refresh } = useLive<DisplayState>('display_state', { p_token: token }, ['flow', 'guests', 'guess'])
  const [full, setFull] = useState(false)
  const [boss] = useState(adminSession)
  const { next, busy, msg } = useNext(state?.event.id)
  useNextKey(useCallback(() => void next().then(refresh), [next, refresh]))
  useWakeLock()
  useEffect(() => { const f = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f) }, [])
  if (error) return <main className="tv"><div className="tv-center"><Vinyl /><h1>Linket virker ikke</h1><p className="lede">Åbn TV-visningen igen fra kontrolpanelet.</p></div></main>
  return <main className="tv">
    {state ? <Scene s={state} offset={offset} /> : <div className="tv-center"><Vinyl spin /></div>}
    <div className="tv-ctl">{!full && document.fullscreenEnabled && <button onClick={(e) => { e.currentTarget.blur(); void document.documentElement.requestFullscreen().catch(() => {}) }}>Fuld skærm</button>}
      {boss && state && <NextButton session={boss} event={state.event.id} version={state.event.version} busy={busy} next={next} refresh={refresh} />}</div>
    {!full && !msg && boss && <span className="tv-key">Mellemrum eller højre pil gør det samme som den gule knap</span>}
    {msg && <span className="tv-key" role="status">{msg}</span>}
    {offline && <span className="tv-off">Venter på forbindelse</span>}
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
  if (ev.paused) return <div className="tv-center" key="pause"><Vinyl /><h1>Pause</h1><p className="lede">Fyld glassene. Vi fortsætter om lidt.</p></div>
  if (ev.screen === 'entry' && entry && s.review) return <CompareScene key="compare" s={s} />
  if (ev.screen === 'entry' && entry) return <EntryScene key={entry.id} s={s} e={entry} offset={offset} />
  if (ev.screen === 'round_intro') return <div className="tv-center" key="intro"><Vinyl spin /><p className="over">{s.queue?.kind === 'round' ? 'Næste kategori' : ev.headline}</p><h1>{s.queue?.kind === 'round' ? s.queue.title : 'Hvem har valgt hvad?'}</h1>
    <p className="lede">{s.queue?.kind === 'round' ? s.queue.prompt : `${some(s.queue?.total, 'bekendelse', 'bekendelser')} fra ${some(s.queue?.people, 'gæst', 'gæster')} i ${some(s.queue?.categories, 'kategori', 'kategorier')}`}</p></div>
  if (ev.screen === 'round_done') return <div className="tv-center" key="done"><Vinyl /><h1>{s.queue?.kind === 'round' ? 'Runden er slut' : 'Alle bekendelser er afsløret'}</h1><p className="lede">Hvad overraskede jer mest?</p></div>
  if (ev.screen === 'scoreboard' && s.standings) return <BoardScene key="board" title="Stillingen" rows={s.standings} percent={percent} note={percent ? 'Score: andel af mulige gættepoint, justeret for hvor godt man forudsagde de andre på egne sange.' : undefined} />
  if (ev.screen === 'session' && s.session) { const w = s.session.winners; return <BoardScene key="session" over={`Session ${s.session.no}`} title={w.length ? `${list(w.map((x) => x.name))} vinder` : 'Sessionen er slut'} rows={s.session.standings} percent={percent} /> }
  if (ev.screen === 'finale') {
    if (ev.finale_step >= 4 && s.standings) return <BoardScene key="final" title="Tak for i aften" rows={s.standings} percent={percent} />
    return <div className="tv-center" key={'f' + ev.finale_step}>{ev.finale_step ? <><Vinyl spin className="gold" /><Award step={ev.finale_step} finale={s.finale} percent={percent} /></> : <><Vinyl spin /><p className="over">{ev.headline}</p><h1>Tid til kåring</h1><p className="lede">Menneskekender, musikekspert og samlet vinder</p></>}</div>
  }
  const url = appUrl(`#/e/${ev.code}`)
  return <div className="tv-lobby" key="lobby"><div><p className="over">{ev.subtitle}</p><h1>{ev.headline}</h1>
    {ev.status === 'open' ? <><p className="lede">Scan koden, og vælg dine musikalske bekendelser.</p><p className="names">{s.guests.names.length ? <>{list(s.guests.names)} {s.guests.names.length === 1 ? 'er med' : 'er med'}</> : 'Hvem er først?'}</p></> : <p className="lede">{s.pool.remaining ? `${s.pool.remaining} bekendelser venter stadig.` : 'Tak, fordi I delte.'}</p>}</div>
    <div className="tv-qr"><QRCodeSVG value={url} size={420} bgColor="#f6ecd9" fgColor="#0b1230" marginSize={2} /><p>Kode <strong>{ev.code}</strong></p></div></div>
}

/** Skruer ned for skriften, til teksten kan være på skærmen. Lange anekdoter må aldrig blive klippet. */
function useFit(dep: string) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return
    const fit = () => { let k = 1; el.style.fontSize = '1em'; while (k > 0.4 && el.offsetHeight > el.parentElement!.clientHeight) { k -= 0.04; el.style.fontSize = k + 'em' } }
    fit(); void document.fonts?.ready.then(fit)
    window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit)
  }, [dep])
  return ref
}

function BoardScene({ rows, percent, title, over, note }: { rows: Standing[]; percent: boolean; title: string; over?: string; note?: string }) {
  const fit = useFit(title + rows.length)
  return <div className="tv-board"><div ref={fit}>{over && <p className="over">{over}</p>}<h1>{title}</h1><Board rows={rows} percent={percent} />{note && <p className="lede">{note}</p>}</div></div>
}
function CompareScene({ s }: { s: DisplayState }) {
  const r = s.review!; const fit = useFit(JSON.stringify(r))
  return <div className="tv-board"><div ref={fit}><h1>Så godt kender {r.owner} jer</h1><Compare r={r} /></div></div>
}

function EntryScene({ s, e, offset }: { s: DisplayState; e: Entry; offset: number }) {
  const left = useCountdown(e.deadline, offset); const v = e.shown
  const revealed = e.steps.slice(0, e.step); const guessing = e.phase === 'guessing'
  const fit = useFit(JSON.stringify([v, e.phase, e.part, s.hits]))
  const facts = ([...(['artist', 'title', 'album', 'year', 'extra'] as const).filter((k) => v[k] != null)])
  return <div className={`tv-entry ${e.phase}`}>
    <div className="tv-disc"><Vinyl spin={s.event.music_status === 'playing'} cover={v.cover} label={<span>{e.number}</span>} />
      {v.cover && <img key={v.cover} src={v.cover} alt="" onError={(x) => { x.currentTarget.style.display = 'none' }} />}</div>
    <div className="tv-text" ref={fit}>
      <p className="over"><span aria-hidden="true">{e.category.icon} </span>{e.category.title}</p>
      {!revealed.length && <><h1 className={`q ${v.anecdote ? 'sub' : ''}`}>{e.category.prompt || e.category.title}</h1></>}
      {v.anecdote && <blockquote className={revealed.length ? 'small' : ''}>{v.anecdote}</blockquote>}
      {v.own_year && !revealed.length && <p className="lede">{e.category.own_year_label} <strong>{v.own_year}</strong></p>}
      <dl className="tv-facts">{facts.map((k) => <div key={k} className={`rev ${k}`}><dt>{k === 'extra' ? e.category.extra_guess : LABEL[k]}</dt><dd>{v[k]}</dd></div>)}</dl>
      {v.person && <div className="tv-person" key="p"><p>Bekendelsen tilhører</p><strong>{v.person}</strong>{s.hits && <small>{s.hits.length ? `Gættet af ${list(s.hits)}` : 'Ingen gættede det'}</small>}</div>}
      {guessing && <p className="tv-ask">{e.part === 'person' ? 'Hvem har valgt sangen?' : 'Hvilket nummer er det?'}</p>}
      {guessing && <p className="tv-count"><b>{e.guessed}</b> af {e.expected} har svaret{left != null && <span className={left <= 10 ? 'low' : ''}>{left}</span>}</p>}
      {!guessing && !v.person && <p className="tv-count">{e.phase === 'locked' ? 'Der er lukket for svar' : 'Mere på vej'}</p>}
    </div></div>
}
