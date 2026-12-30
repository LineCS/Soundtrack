import { useEffect, useRef, useState } from 'react'
import { LABEL } from '../lib/logic'
import { lookUp, playable, searchMusic, spotifyUrl, trackLink, type Hit } from '../lib/music'
import type { Field, GuestQuestion, Vals } from '../lib/types'
import { Note } from '../ui/bits'

const has = (v: Vals, k: Field) => String(v[k] ?? '').trim() !== ''
/** Samme regel som i databasen: musik er valgt, og alle obligatoriske felter er udfyldt. */
export function clearGone(q: GuestQuestion, v: Vals) {
  const missing = (Object.keys(q.fields) as Field[]).filter((k) => q.fields[k].on && q.fields[k].req && !has(v, k))
  const music = has(v, 'artist') || has(v, 'title') || has(v, 'album')
  return { missing, any: music || has(v, 'anecdote') || has(v, 'extra') || has(v, 'year') || has(v, 'own_year'), ready: music && !missing.length }
}

export function CategoryForm({ q, token, vals, onChange, status, error, onDone, onSilent }: {
  q: GuestQuestion; token: string; vals: Vals; onChange: (v: Vals) => void; status: string; error: string; onDone: () => void; onSilent: () => void
}) {
  const [text, setText] = useState(''); const [hits, setHits] = useState<Hit[]>([]); const [find, setFind] = useState<'idle' | 'busy' | 'none' | 'fail'>('idle')
  const [byHand, setByHand] = useState(!q.music_search || (!vals.mbid && !!(vals.artist || vals.title || vals.album)))
  const [moreLink, setMoreLink] = useState(false)
  // “filling”: årstal og link hentes. “leaving”: gæsten har trykket Færdig, mens det stod på.
  const [filling, setFilling] = useState(false); const [leaving, setLeaving] = useState(false)
  // Sangen er ikke forbundet til Spotify. Gæsten får det at vide, før svaret er færdigt.
  const [silent, setSilent] = useState(false); const tried = useRef('')
  const now = useRef(vals); now.current = vals
  const s = clearGone(q, vals)
  const on = (k: Field) => q.fields[k]?.on
  const set = (k: keyof Vals, v: string) => {
    const n: Vals = { ...vals, [k]: k === 'year' || k === 'own_year' ? (v ? Number(v) : undefined) : v }
    // Skriver gæsten noget andet, passer det fundne cover ikke længere.
    if ((k === 'artist' || k === 'title') && vals.mbid) { delete n.mbid; delete n.cover; delete n.artists; delete n.duration_ms }
    onChange(n)
  }
  const picked = !!vals.mbid && !byHand
  const searching = !picked && !byHand && !q.locked
  const query = text.trim()
  useEffect(() => {
    setHits([]); setFind('idle')
    if (!searching || query.length < 3) return
    const c = new AbortController()
    const t = setTimeout(() => {
      setFind('busy')
      searchMusic(token, query, c.signal).then((h) => { setHits(h); setFind(h.length ? 'idle' : 'none') }).catch(() => { if (!c.signal.aborted) setFind('fail') })
    }, 450)
    return () => { clearTimeout(t); c.abort() }
  }, [query, searching, token])

  /** Henter resten til en valgt eller håndskrevet sang. Det, gæsten selv har skrevet, bliver aldrig overskrevet. */
  const fill = async (h: { artist: string; title: string; album?: string; mbid?: string }, hand = false) => {
    setFilling(true)
    const d = await lookUp(token, h); const v = now.current
    if (d) tried.current = h.artist + '|' + h.title
    if (d && v.artist === h.artist && v.title === h.title) onChange(hand ? { ...v, link: v.link || d.link } : { ...v, artists: d.artists ?? v.artists, mbid: d.mbid ?? v.mbid, album: d.album ?? v.album, cover: d.cover ?? v.cover, link: v.link || d.link, duration_ms: d.duration_ms ?? v.duration_ms, year: v.year ?? d.year })
    setFilling(false)
  }
  const pick = (h: Hit) => { onChange({ ...vals, artist: h.artist, artists: h.artists, title: h.title, mbid: h.mbid, cover: h.cover, duration_ms: h.duration_ms, album: h.album, year: h.year, link: h.link }); setMoreLink(false); void fill(h) }
  const other = () => { const n = { ...vals }; for (const k of ['artist', 'artists', 'title', 'album', 'year', 'cover', 'link', 'mbid', 'duration_ms'] as const) delete n[k]; onChange(n); setText('') }
  const hand = () => {
    // “abba waterloo” skal ikke skrives igen. Resten retter gæsten selv.
    if (!vals.title && !vals.artist && query) onChange({ ...vals, title: query })
    setByHand(true)
  }
  const done = () => {
    if (leaving) return
    // Et opslag, der ikke svarede første gang, får et forsøg mere.
    if (!filling && !q.locked && vals.artist && vals.title && !vals.link && tried.current !== vals.artist + '|' + vals.title) void fill({ artist: vals.artist, title: vals.title, album: vals.album, mbid: vals.mbid }, byHand)
    setLeaving(true)
  }
  useEffect(() => {
    if (!leaving || filling) return
    setLeaving(false)
    if (!q.locked && clearGone(q, now.current).ready && !playable(now.current)) { setSilent(true); window.scrollTo(0, 0) } else onDone()
  }, [leaving, filling, onDone, q])
  const input = (k: 'artist' | 'title' | 'album') => on(k) && <label className="field"><span>{LABEL[k]}{!q.fields[k].req && <em>valgfrit</em>}</span>
    <input value={vals[k] ?? ''} onChange={(e) => set(k, e.target.value)} maxLength={200} disabled={q.locked} autoComplete="off" autoCorrect="off" enterKeyHint="next" /></label>
  const year = (k: 'year' | 'own_year', label: string) => on(k) && <label className="field short"><span>{label}{!q.fields[k].req && <em>valgfrit</em>}</span>
    <YearInput value={vals[k]} disabled={q.locked} onChange={(v) => set(k, v)} /></label>
  if (silent) {
    const good = playable(vals)
    return (
      <main className="phone with-bar silent">
        <button className="back" onClick={() => setSilent(false)}>Tilbage til svaret</button>
        <header className="page-head"><h1>{good ? 'Nu kan sangen spille' : 'Sangen er ikke forbundet'}</h1>
          <p className="prompt"><strong>{[vals.title || vals.album, vals.artist].filter(Boolean).join(' med ')}</strong></p>
          {!good && <p>Vi kan ikke finde den på Spotify, så der bliver helt stille, når det er dens tur.</p>}</header>
        {good ? <div className="stack"><p>Linket er sat ind. Tryk Færdig.</p></div> : <div className="stack">
          {q.music_search && <button type="button" className="btn" onClick={() => { const t = [vals.title, byHand ? vals.artist : ''].filter(Boolean).join(' '); other(); setText(t); setByHand(false); setSilent(false); window.scrollTo(0, 0) }}>Søg efter en anden udgave</button>}
          <p>Eller <a href={spotifyUrl({ artist: vals.artist, title: vals.title, album: vals.album })} target="_blank" rel="noreferrer">find den i Spotify</a>, tryk Del og Kopiér link, og sæt linket ind her.</p>
          <label className="field"><span>Link fra Spotify</span><input value={vals.link ?? ''} onChange={(e) => set('link', trackLink(e.target.value))} inputMode="url" autoComplete="off" placeholder="https://open.spotify.com/track/..." />
            {vals.link && <small className="warn">Linket skal være til selve sangen og begynde med https://open.spotify.com/track/</small>}</label>
        </div>}
        <div className="bar"><button className={good ? 'btn' : 'btn ghost'} onClick={() => { if (!good) onSilent(); onDone() }}>{good ? 'Færdig' : 'Gem den alligevel'}</button>
          <p className="fine">{good ? 'Gemt' : 'Så skal quizmasteren selv finde musikken til den.'}</p></div>
      </main>
    )
  }
  return (
    <main className="phone with-bar">
      <button className="back" onClick={done}>Alle kategorier</button>
      <header className="page-head"><span className="big-ico" aria-hidden="true">{q.icon}</span><h1>{q.title}</h1><p className="prompt">{q.prompt}</p>{q.help && <p className="muted">{q.help}</p>}</header>
      {q.locked && <Note>Denne besvarelse kan ikke ændres længere.</Note>}
      <div className="stack">
        {searching && <><label className="field find"><span>Find sangen</span><input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Fx abba waterloo" maxLength={120} autoComplete="off" autoCorrect="off" enterKeyHint="search" /><small>Skriv kunstner og titel. Årstal og album kommer af sig selv.</small></label>
          {find === 'busy' && <p className="muted" role="status">Søger</p>}
          {find === 'none' && <p className="muted" role="status">Ingen træf. Prøv med både kunstner og titel, eller skriv sangen selv.</p>}
          {find === 'fail' && <p className="muted" role="status">Søgningen svarer ikke lige nu. Prøv igen, eller skriv sangen selv.</p>}
          {hits.length > 0 && <div className="hits"><p>Tryk på din sang</p>{hits.map((h) => <button type="button" key={h.key} onClick={() => pick(h)}><strong>{h.title}</strong><span>{h.artist}{h.album ? ` · ${h.album}` : ''}</span></button>)}</div>}
          <button type="button" className="text" onClick={hand}>Jeg kan ikke finde den. Skriv selv</button></>}
        {byHand && <>{input('artist')}{input('title')}{input('album')}
          {q.music_search && !q.locked && <button type="button" className="text" onClick={() => { other(); setByHand(false) }}>Søg efter sangen i stedet</button>}</>}
        {picked && <><div className="picked">{vals.cover && <img key={vals.cover} src={vals.cover} alt="" onError={(e) => { e.currentTarget.style.display = 'none' }} />}<p><strong>{vals.title}</strong>{vals.artist}{vals.album ? <small>{vals.album}</small> : null}</p></div>
          <div className="row wrap">{vals.link && <a className="btn ghost small" href={vals.link} target="_blank" rel="noreferrer">Tjek den i Spotify</a>}{!q.locked && <button type="button" className="btn ghost small" onClick={other}>Vælg en anden sang</button>}</div></>}
        {picked && !filling && !vals.link && !q.locked && <Note>Vi fandt ikke sangen på Spotify, så den kan ikke spille af sig selv. Åbn sangen i Spotify, tryk Del og Kopiér link, og sæt det ind nedenfor.</Note>}
        {filling && !byHand && <p className="muted" role="status">Henter årstal og album. Skriv bare din historie imens.</p>}
        {(picked || byHand || vals.year) && year('year', 'Udgivelsesår')}{picked && !filling && !q.locked && <small className="muted">{vals.year ? 'Passer årstallet? Ellers ret det. De andre får point for at gætte det.' : 'Vi fandt ikke årstallet. Skriv det gerne selv.'}</small>}
        {year('own_year', q.own_year_label)}
        {on('extra') && <label className="field"><span>{q.extra_label}{!q.fields.extra.req && <em>valgfrit</em>}</span><input value={vals.extra ?? ''} onChange={(e) => set('extra', e.target.value)} maxLength={120} disabled={q.locked} autoComplete="off" /></label>}
        {on('anecdote') && <label className="field"><span>{q.anecdote_label}{!q.fields.anecdote.req && <em>valgfrit</em>}</span>
          <textarea rows={3} value={vals.anecdote ?? ''} onChange={(e) => set('anecdote', e.target.value)} maxLength={600} disabled={q.locked} />
          <small>Vises for alle, før de gætter. Skriv ikke dit navn.</small></label>}
        {!picked && !byHand ? null : moreLink || (picked && !filling && !vals.link) ? <label className="field"><span>Link fra Spotify<em>valgfrit</em></span><input value={vals.link ?? ''} onChange={(e) => set('link', trackLink(e.target.value))} inputMode="url" placeholder="https://open.spotify.com/track/..." disabled={q.locked} />
          {vals.link && !playable(vals) && <small className="warn">Linket skal være til selve sangen og begynde med https://open.spotify.com/track/</small>}</label>
          : !q.locked && <button type="button" className="text" onClick={() => setMoreLink(true)}>Forkert udgave? Indsæt dit eget Spotify-link</button>}
        {s.any && !q.locked && <button type="button" className="text danger" onClick={() => { now.current = {}; onChange({}); onDone() }}>Fjern denne besvarelse</button>}
      </div>
      <div className="bar">{error && <Note tone="bad">{error}</Note>}
        <button className="btn" disabled={leaving} onClick={done}>{leaving ? 'Tjekker, om sangen kan spille' : s.ready ? 'Færdig' : s.any ? 'Tilbage, jeg gør den færdig senere' : 'Tilbage'}</button>
        <p className="fine">{s.any && s.missing.length ? `Mangler: ${s.missing.map((k) => LABEL[k].toLowerCase()).join(', ')}` : status === 'offline' ? 'Gemt på telefonen. Sendes, når der er forbindelse.' : status === 'saving' ? 'Gemmer' : 'Gemt'}</p></div>
    </main>
  )
}

/** Holder halvskrevne årstal lokalt, så kun fire cifre bliver gemt. */
function YearInput({ value, onChange, disabled }: { value?: number; onChange: (v: string) => void; disabled: boolean }) {
  const [t, setT] = useState(value ? String(value) : '')
  useEffect(() => { if (value) setT(String(value)) }, [value])
  return <input value={t} disabled={disabled} inputMode="numeric" placeholder="19.." onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 4); setT(v); if (v.length === 4 || v === '') onChange(v) }} />
}
