import { useEffect, useState } from 'react'
import { rpc } from '../lib/api'
import { ASK, LABEL, appUrl, genitive, guide, primaryAction } from '../lib/logic'
import { spotifyUrl } from '../lib/music'
import { pauseQuiz } from '../lib/remote'
import type { AdminState, Cat, Track } from '../lib/types'
import { useCountdown, useFresh, useTimeUp, useWakeLock } from '../lib/useLive'
import { Board, Compare, Note } from '../ui/bits'
import { Confirm, Dialog } from '../ui/Dialog'
import type { Ctl } from './Admin'

const PHASE = { pending: 'Venter', guessing: 'Der svares', locked: 'Lukket for svar', revealing: 'Facit afsløres', done: 'Afsluttet', skipped: 'Sprunget over' }

export function AdminLive({ s, ctl, offset }: { s: AdminState; ctl: Ctl; offset: number }) {
  useWakeLock()
  const { event: ev, entry } = s
  const [busy, setBusy] = useState(false); const [ask, setAsk] = useState<null | { title: string; text: string; yes: string; act: string }>(null)
  const left = useCountdown(entry?.deadline, offset)
  const fresh = useFresh(entry); useTimeUp(ev, entry, offset, ctl.refresh)
  const answering = ev.screen === 'entry' && !ev.paused && entry?.phase === 'guessing'
  // Serveren afviser et tryk, hvis skærmen var forældet. Derfor kan dobbeltklik aldrig springe et trin over.
  const flow = async (action: string, arg?: string) => {
    if (busy) return
    setBusy(true)
    try { await ctl.run(() => rpc('admin_flow', { p_session: ctl.session, p_event: ctl.id, p_action: action, p_version: ev.version, p_arg: arg ?? null })) } finally { setBusy(false) }
  }
  const [check, setCheck] = useState<{ missing: { name: string; n: number }[]; now: boolean | null } | null>(null)
  useEffect(() => { rpc<NonNullable<typeof check>>('admin_music_check', { p_session: ctl.session, p_event: ctl.id }).then(setCheck).catch(() => {}) }, [ctl.session, ctl.id, ev.version, s.pool.total])
  const main = primaryAction(s)
  const mid = ev.screen === 'entry' && !!entry && ['guessing', 'locked', 'revealing'].includes(entry.phase)
  const guarded = (act: string, title: string, yes: string) => mid ? setAsk({ act, title, yes, text: 'I er midt i en besvarelse. Den tæller ikke med, før den er afsløret helt, men I kan vende tilbage til den.' }) : void flow(act)
  const joined = s.guests.filter((g) => g.active); const subs = joined.filter((g) => g.submitted).length
  const music = (a: string) => void ctl.run(() => rpc('admin_music', { p_session: ctl.session, p_event: ctl.id, p_action: a }))
  const lowGuests = ev.status === 'open' ? joined.filter((g) => !g.submitted) : []

  const demoCanGuess = ev.is_demo && !ev.paused && ev.screen === 'entry' && entry?.phase === 'guessing' && (entry.guessed ?? 0) < (entry.expected ?? 0)
  const before = !s.pool.played && ['lobby', 'round_intro'].includes(ev.screen)
  // På Mac'en starter knappen den samme fil som et dobbeltklik på "Start musik" (scripts/lav-tv-knap.sh). Andre steder åbnes TV-visningen bare.
  const mac = /Mac/.test(navigator.platform) && navigator.maxTouchPoints < 2
  const tvLink = mac ? <span className="row wrap"><a className={`btn small ${ev.display_online ? 'ghost' : ''}`} href={`soundtrack://vis/${ctl.id}`}>Vis på TV</a><a className="text small" href={appUrl('#/tv/' + ev.display_token)} target="_blank" rel="noreferrer">Åbn i en fane</a></span>
    : <a className={`btn small ${ev.display_online ? 'ghost' : ''}`} href={appUrl('#/tv/' + ev.display_token)} target="_blank" rel="noreferrer">Åbn TV-visning</a>

  return <div className="live">
    <section className="chips" aria-label="Status">
      <span><b>{joined.length}</b> gæster</span><span><b>{subs}</b> har sendt svar</span><span><b>{s.pool.played}</b> af {s.pool.total} spillet</span>
      <span className={ev.display_online ? 'ok' : 'off'}>{ev.display_online ? 'TV forbundet' : 'TV ikke forbundet'}</span>
      <span className={ev.dj_online ? 'ok' : 'off'}>{ev.dj_online ? 'Musik forbundet' : 'Musik ikke forbundet'}</span>
      <span className={ev.music_status === 'playing' ? 'ok' : ''}>{{ playing: 'Musikken spiller', paused: 'Musikken er på pause', idle: 'Ingen musik' }[ev.music_status]}</span>
    </section>

    <section className="stage">
      {ev.paused ? <><p className="over">Pause</p><h2>Quizzen holder pause</h2><p className="muted">Alt er gemt. Fortsæt, når I er klar.</p></>
        : ev.screen === 'entry' && entry ? <>
          <p className="over">Besvarelse {entry.number} af {entry.total} · {entry.phase !== 'guessing' ? PHASE[entry.phase] : ASK[entry.part]}</p>
          <h2><span aria-hidden="true">{entry.category.icon} </span>{entry.category.title}</h2>
          {entry.shown.anecdote && <blockquote>{entry.shown.anecdote}</blockquote>}
          {entry.phase === 'guessing' && <div className="count"><b>{entry.guessed}</b><span>af {entry.expected} har svaret{left != null && <> · <strong>{left} sek.</strong></>}</span>{!!s.waiting?.length && s.waiting.length <= 6 && <small>Mangler: {s.waiting.join(', ')}</small>}</div>}
          {entry.phase !== 'guessing' && <ul className="reveal-list">{entry.steps.map((k, i) => <li key={k} className={i < entry.step ? 'on' : ''}><span>{LABEL[k as Cat]}</span><b>{i < entry.step ? String(entry.shown[k as 'artist'] ?? '') : 'Skjult'}</b></li>)}</ul>}
        </> : ev.screen === 'finale' ? <><p className="over">Kåring</p><h2>{ev.finale_step ? 'Trin ' + ev.finale_step + ' af 4' : 'Klar til at kåre vinderne'}</h2></>
        : ev.screen === 'session' ? <><p className="over">Session {s.session.no} er slut</p><h2>{s.session.winners.length ? `${s.session.winners.map((w) => w.name).join(', ')} vinder` : 'Ingen fik point'}</h2></>
        : ev.screen === 'scoreboard' ? <><p className="over">Stillingen vises på skærmen</p></>
        : ev.screen === 'round_intro' ? <><p className="over">Klar til start</p><h2>{s.queue?.title}</h2><p className="muted">{s.queue?.total} {s.queue?.total === 1 ? 'besvarelse' : 'besvarelser'} fra {s.queue?.people} {s.queue?.people === 1 ? 'gæst' : 'gæster'}.</p></>
        : ev.screen === 'round_done' ? <><p className="over">Færdig</p><h2>{s.queue?.title} er spillet</h2>{!!s.queue?.skipped && <p className="muted">{s.queue.skipped} blev sprunget over. Du kan finde dem i listen nedenfor.</p>}</>
        : <><p className="over">Pauseskærm</p><h2>{s.pool.total ? `${s.pool.remaining} besvarelser venter i puljen` : 'Venter på de første besvarelser'}</h2>
          {lowGuests.length > 0 && <p className="muted">Har ikke sendt endnu: {lowGuests.map((g) => g.name).join(', ')}</p>}
          {!s.pool.total && <p className="muted">Vis QR-koden på TV’et, eller find den under Gæster.</p>}</>}
      <p className="guide"><b>Gør nu</b>{demoCanGuess && !entry?.guessed ? 'Tryk på “Lad demogæsterne svare”. Til festen svarer gæsterne selv på deres telefon.' : guide(s)}</p>
    </section>

    {before && <section className="tools"><h3>Før I starter</h3><ul className="ready">
      <li className={ev.display_online ? 'ok' : ''}><div><b>TV’et</b><small>{ev.display_online ? 'Forbundet' : mac ? 'Tryk på “Vis på TV”. Sker der ikke noget, så dobbeltklik på startfilen på Mac’en.' : 'Åbn siden på computeren ved TV’et, og vælg fuld skærm.'}</small></div>{tvLink}</li>
      <li className={subs ? 'ok' : ''}><div><b>Gæsterne</b><small>{subs ? `${subs} har sendt deres svar` : 'Send dem linket, så de kan vælge sange på deres telefon.'}</small></div><a className="btn ghost small" href={`#/admin/${ctl.id}/gaester`}>Vis link og QR-kode</a></li>
      <li><div><b>Dig selv</b><small>Åbn gæstesiden i denne browser på din telefon. Så gætter du med og har den gule knap øverst på samme skærm.</small></div><a className="btn ghost small" href={`#/e/${ev.code}`}>Gæt selv med</a></li>
      <li className={ev.dj_online ? 'ok' : ''}><div><b>Musikken</b><small>{ev.dj_online ? 'Forbundet. Sangene starter af sig selv.' : 'Forbind Spotify på din Mac, så spiller sangene af sig selv.'}</small></div><a className="btn ghost small" href={`#/admin/${ctl.id}/indstillinger`}>Vis hvordan</a></li></ul>
      {!!check?.missing.length && <Note>Nogle sange mangler et Spotify-link og kan ikke spille af sig selv: {check.missing.map((x) => `${x.name} (${x.n})`).join(', ')}. Bed dem åbne deres svar og sætte et link ind.</Note>}</section>}
    {check?.now === false && ev.screen === 'entry' && !ev.paused && ev.dj_online && entry?.phase !== 'done' && <section className="tools warn"><p>Denne sang mangler et Spotify-link og spiller ikke af sig selv. Spring den over, eller lad en gæst finde den fra DJ-siden.</p></section>}
    {!before && !ev.display_online && <section className="tools warn"><p>TV’et er ikke forbundet, så gæsterne kan ikke se quizzen.</p>{tvLink}</section>}
    {ev.screen === 'entry' && entry?.phase === 'done' && s.owner_review && <details className="tools"><summary>{genitive(s.owner_review.owner)} forudsigelser</summary><Compare r={s.owner_review} /></details>}
    {ev.screen === 'entry' && entry?.phase === 'done' && s.review && <Review s={s} ctl={ctl} />}

    <section className="tools"><h3>Flere valg</h3><div className="row wrap">
      {ev.paused || answering ? null : <button className="btn ghost" disabled={busy} onClick={() => void flow('pause')}>Pause</button>}
      {ev.screen === 'entry' && !ev.paused && <a className="btn ghost" href={appUrl('#/dj/' + ev.dj_token)} target="_blank" rel="noreferrer">Åbn DJ-siden (viser nummeret)</a>}
      {ev.screen === 'entry' && entry?.phase === 'locked' && <button className="btn ghost" disabled={busy} onClick={() => void flow('reopen')}>Åbn for svar igen</button>}
      {ev.screen === 'entry' && entry && ['guessing', 'locked'].includes(entry.phase) && <button className="btn ghost" disabled={busy || ev.paused} onClick={() => setAsk({ act: 'skip', title: 'Spring besvarelsen over?', yes: 'Spring over', text: 'Gættene på den slettes. Du kan vende tilbage til den senere.' })}>Spring over</button>}
      {(ev.screen === 'entry' ? (entry?.number ?? 0) > 1 : ev.screen === 'round_done') && <button className="btn ghost" disabled={busy || ev.paused} onClick={() => void flow('prev')}>Forrige besvarelse</button>}
      {ev.screen === 'finale' && ev.finale_step > 0 && <button className="btn ghost" disabled={busy} onClick={() => void flow('finale_prev')}>Et trin tilbage</button>}
      {main?.action === 'show_scoreboard' && <button className="btn ghost" disabled={busy} onClick={() => void flow('next')}>Næste besvarelse uden stillingen</button>}
      {(ev.screen === 'finale' || (ev.screen === 'scoreboard' && main?.action !== 'hide_scoreboard')) && <button className="btn ghost" disabled={busy} onClick={() => void flow('hide_scoreboard')}>Tilbage til quizzen</button>}
      {!['scoreboard', 'finale'].includes(ev.screen) && main?.action !== 'show_scoreboard' && s.pool.played > 0 && <button className="btn ghost" disabled={busy} onClick={() => guarded('show_scoreboard', 'Vis stillingen nu?', 'Vis stillingen')}>Vis stillingen på TV</button>}
      {ev.screen !== 'finale' && s.session.played > 0 && !s.session.closed && <button className="btn ghost" disabled={busy} onClick={() => setAsk({ act: 'end_session', title: 'Afslut sessionen?', yes: 'Kår sessionens vinder', text: `${mid ? 'Den igangværende besvarelse flyttes til næste session. ' : ''}Vinderen af de ${s.session.played} spillede besvarelser vises på skærmen. Alle point tæller stadig med i aftenens samlede stilling.` })}>Afslut session {s.session.no}</button>}
      {ev.screen !== 'finale' && s.pool.played > 0 && <button className="btn ghost" disabled={busy} onClick={() => setAsk({ act: 'finale', title: 'Gå til kåringen nu?', yes: 'Gå til kåringen', text: `${s.pool.remaining ? `Der er ${s.pool.remaining} besvarelser tilbage. ` : ''}Vinderne findes ud fra det, I har spillet. Du kan altid vende tilbage og fortsætte.` })}>Afslut og kår vindere</button>}
      {ev.screen !== 'lobby' && <button className="btn ghost" disabled={busy} onClick={() => guarded('lobby', 'Skift til pauseskærmen?', 'Vis pauseskærm')}>Vis pauseskærm</button>}
    </div></section>

    <details className="tools"><summary>Stillingen</summary><Board rows={s.standings} percent={ev.ranking === 'percent'} /></details>
    <details className="tools"><summary>Sjældne valg</summary>
    {ev.screen === 'entry' && !ev.paused && <div className="row wrap">
      {ev.music_status === 'playing' ? <button className="btn ghost" onClick={() => music('pause')}>Stop pladen på TV</button> : <button className="btn ghost" onClick={() => music(ev.music_status === 'paused' ? 'resume' : 'play')}>Drej pladen på TV</button>}
      {entry?.phase !== 'done' && <Peek ctl={ctl} key={entry?.id} />}</div>}
    {s.items && s.items.length > 0 && <details className="sub"><summary>Spring til en bestemt besvarelse</summary><div className="dots">{s.items.map((x, i) => <button key={x.id} className={`dot ${x.phase} ${x.id === entry?.id ? 'now' : ''}`} disabled={busy || ev.paused} aria-label={`Besvarelse ${i + 1}, ${PHASE[x.phase]}`} title={PHASE[x.phase]} onClick={() => void flow('goto', x.id)}>{i + 1}</button>)}</div></details>}
    <details className="sub"><summary>Kør en runde med én kategori</summary><p className="muted">Puljen er den normale måde at spille på. Skifter du, fortsætter de øvrige besvarelser i puljen bagefter, og intet bliver vist to gange.</p>
      <ul className="rounds">{s.questions.filter((q) => q.active && !q.deleted && q.answers > 0).map((q) => <li key={q.id}><span>{q.config.icon} {q.title}</span><small>{q.played} af {q.answers} spillet</small><button className="btn ghost small" disabled={busy || ev.paused || mid} onClick={() => void flow('start_round', q.id)}>Start</button></li>)}</ul></details>
    </details>

    <div className="action">{ev.screen === 'entry' && !ev.paused && entry?.phase === 'done' && s.owner_review && !ev.compare && <button className="btn huge second" disabled={busy} onClick={() => void flow('compare')}>Vis {genitive(s.owner_review.owner)} forudsigelser<small>Kan springes over</small></button>}
      {demoCanGuess && <button className="btn huge second" disabled={busy} onClick={() => void ctl.run(() => rpc('admin_demo_guess', { p_session: ctl.session, p_event: ctl.id }))}>Lad demogæsterne svare<small>Findes kun i demoen</small></button>}
      {answering && <button className="btn huge second" onClick={() => void ctl.run(() => pauseQuiz(ctl.session, ctl.id))}>Pause<small>Stopper tiden og musikken</small></button>}
      {main ? <button className="btn huge" disabled={busy || fresh} onClick={() => void flow(main.action, main.arg)}>{main.label}{main.hint && <small>{main.hint}</small>}</button>
      : <p className="muted center">{ev.screen === 'finale' ? 'Alt er kåret. Tak for i aften.' : 'Quizzen kan starte, når den første besvarelse er klar.'}</p>}</div>
    {ask && <Confirm title={ask.title} text={ask.text} yes={ask.yes} onYes={() => flow(ask.act)} onClose={() => setAsk(null)} />}
  </div>
}

function Peek({ ctl }: { ctl: Ctl }) {
  const [step, setStep] = useState(0); const [d, setD] = useState<{ track: Track; anecdote?: string; owner: string } | null>(null)
  return <><button className="btn ghost spoiler" onClick={() => setStep(1)}>Smugkig på facit</button>
    {step > 0 && <Dialog title="Facit" onClose={() => { setStep(0); setD(null) }}>
      {!d ? <><p>Du ser både nummeret og personen. Så kan du ikke selv gætte med på denne.</p><div className="row"><button className="btn ghost" onClick={() => setStep(0)}>Nej, jeg gætter med</button>
        <button className="btn danger" onClick={() => void ctl.run(async () => setD(await rpc('admin_peek', { p_session: ctl.session, p_event: ctl.id })))}>Vis facit</button></div></>
        : <><dl className="facit">{(['artist', 'title', 'album', 'year'] as const).map((k) => d.track[k] && <div key={k}><dt>{LABEL[k]}</dt><dd>{d.track[k]}</dd></div>)}<div><dt>Personen bag</dt><dd>{d.owner}</dd></div></dl>
          <div className="row"><a className="btn ghost" href={spotifyUrl(d.track)} target="_blank" rel="noreferrer">Åbn i Spotify</a><button className="btn" onClick={() => { setStep(0); setD(null) }}>Skjul igen</button></div></>}
    </Dialog>}</>
}

function Review({ s, ctl }: { s: AdminState; ctl: Ctl }) {
  const e = s.entry!; const cats = e.cats
  const accept = (c: Cat, t: string) => void ctl.run(() => rpc('admin_accept', { p_session: ctl.session, p_entry: e.id, p_category: c, p_text: t, p_on: true }))
  const setPts = (g: string, c: Cat, p: number) => void ctl.run(() => rpc('admin_set_points', { p_session: ctl.session, p_entry: e.id, p_guest: g, p_category: c, p_points: p }))
  return <details className="tools"><summary>Ret point eller godkend et svar</summary>
    <Note>Tryk på et point for at skifte mellem rigtigt og forkert. “Godkend” gælder alle, der har skrevet det samme.</Note>
    <div className="scroll"><table className="review"><thead><tr><th>Gæst</th>{cats.map((c) => <th key={c}>{LABEL[c]}</th>)}</tr></thead>
      <tbody>{s.review!.map((r) => <tr key={r.id} className={r.own ? 'own' : ''}><td>{r.name}{r.own && <small>egen besvarelse</small>}</td>{cats.map((c) => {
        const p = r.points[c] ?? 0; const max = e.category.points[c]
        return <td key={c}><span>{r.vals[c] ?? '–'}</span>{!r.own && <button className={`pt ${p ? 'yes' : ''}`} aria-label={`${r.name}, ${LABEL[c]}: ${p} point. Skift`} onClick={() => setPts(r.id, c, p ? 0 : max)}>{p}</button>}
          {!r.own && !p && r.vals[c] && c !== 'person' && <button className="text small" onClick={() => accept(c, String(r.vals[c]))}>Godkend</button>}</td>
      })}</tr>)}</tbody></table></div></details>
}
