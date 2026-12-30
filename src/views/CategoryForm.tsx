import { useEffect, useState } from 'react'
import { LABEL } from '../lib/logic'
import { searchMusic, type Hit } from '../lib/music'
import type { Field, GuestQuestion, Vals } from '../lib/types'
import { Note } from '../ui/bits'

const has = (v: Vals, k: Field) => String(v[k] ?? '').trim() !== ''
/** Samme regel som i databasen: musik er valgt, og alle obligatoriske felter er udfyldt. */
export function clearGone(q: GuestQuestion, v: Vals) {
  const missing = (Object.keys(q.fields) as Field[]).filter((k) => q.fields[k].on && q.fields[k].req && !has(v, k))
  const music = has(v, 'artist') || has(v, 'title') || has(v, 'album')
  return { missing, any: music || has(v, 'anecdote') || has(v, 'extra') || has(v, 'year') || has(v, 'own_year'), ready: music && !missing.length }
}

export function CategoryForm({ q, vals, onChange, status, error, onDone }: {
  q: GuestQuestion; vals: Vals; onChange: (v: Vals) => void; status: string; error: string; onDone: () => void
}) {
  const [hits, setHits] = useState<Hit[]>([]); const [find, setFind] = useState<'idle' | 'busy' | 'none' | 'fail'>('idle')
  const [moreLink, setMoreLink] = useState(!!vals.link)
  const s = clearGone(q, vals)
  const on = (k: Field) => q.fields[k]?.on
  const set = (k: keyof Vals, v: string) => {
    const n: Vals = { ...vals, [k]: k === 'year' || k === 'own_year' ? (v ? Number(v) : undefined) : v }
    // Skriver gæsten noget andet, passer det fundne cover ikke længere.
    if ((k === 'artist' || k === 'title') && vals.mbid) { delete n.mbid; delete n.cover; delete n.artists; delete n.duration_ms }
    onChange(n)
  }
  const artist = (vals.artist ?? '').trim(); const title = (vals.title ?? '').trim()
  const picked = !!vals.mbid
  const wants = q.music_search && !q.locked && !picked && title.length >= 2 && (artist.length >= 2 || title.length >= 4)
  useEffect(() => {
    setHits([]); setFind('idle')
    if (!wants) return
    const c = new AbortController()
    const t = setTimeout(() => {
      setFind('busy')
      searchMusic(artist, title, c.signal).then((h) => { setHits(h); setFind(h.length ? 'idle' : 'none') }).catch(() => { if (!c.signal.aborted) setFind('fail') })
    }, 900)
    return () => { clearTimeout(t); c.abort() }
  }, [artist, title, wants])
  const pick = (h: Hit) => onChange({ ...vals, artist: h.artist, artists: h.artists, title: h.title, mbid: h.mbid, cover: h.cover, duration_ms: h.duration_ms, album: h.album ?? vals.album, year: vals.year ?? h.year })
  const input = (k: 'artist' | 'title' | 'album') => on(k) && <label className="field"><span>{LABEL[k]}{!q.fields[k].req && <em>valgfrit</em>}</span>
    <input value={vals[k] ?? ''} onChange={(e) => set(k, e.target.value)} maxLength={200} disabled={q.locked} autoComplete="off" autoCorrect="off" enterKeyHint="next" /></label>
  const year = (k: 'year' | 'own_year', label: string) => on(k) && <label className="field short"><span>{label}{!q.fields[k].req && <em>valgfrit</em>}</span>
    <YearInput value={vals[k]} disabled={q.locked} onChange={(v) => set(k, v)} /></label>
  return (
    <main className="phone with-bar">
      <button className="back" onClick={onDone}>Alle kategorier</button>
      <header className="page-head"><span className="big-ico" aria-hidden="true">{q.icon}</span><h1>{q.title}</h1><p className="prompt">{q.prompt}</p>{q.help && <p className="muted">{q.help}</p>}</header>
      {q.locked && <Note>Denne besvarelse kan ikke ændres længere.</Note>}
      <div className="stack">
        {input('artist')}{input('title')}
        {picked && <div className="picked">{vals.cover && <img src={vals.cover} alt="" onError={(e) => { e.currentTarget.style.display = 'none' }} />}<p><strong>{vals.title}</strong>{vals.artist}{vals.album ? <small>{vals.album}</small> : null}</p></div>}
        {find === 'busy' && <p className="muted" role="status">Slår nummeret op. Du kan bare skrive videre.</p>}
        {find === 'none' && <p className="muted" role="status">Ingen træf. Det gør ikke noget, dine egne ord er nok.</p>}
        {find === 'fail' && <p className="muted" role="status">Opslaget svarer ikke lige nu. Dine egne ord er nok.</p>}
        {hits.length > 0 && <div className="hits"><p>Er det en af disse?</p>{hits.map((h) => <button type="button" key={h.key} onClick={() => pick(h)}><strong>{h.title}</strong><span>{h.artist}{h.year ? `, ${h.year}` : ''}</span></button>)}</div>}
        {input('album')}
        {year('year', 'Udgivelsesår')}{year('own_year', q.own_year_label)}
        {on('extra') && <label className="field"><span>{q.extra_label}{!q.fields.extra.req && <em>valgfrit</em>}</span><input value={vals.extra ?? ''} onChange={(e) => set('extra', e.target.value)} maxLength={120} disabled={q.locked} autoComplete="off" /></label>}
        {on('anecdote') && <label className="field"><span>{q.anecdote_label}{!q.fields.anecdote.req && <em>valgfrit</em>}</span>
          <textarea rows={3} value={vals.anecdote ?? ''} onChange={(e) => set('anecdote', e.target.value)} maxLength={600} disabled={q.locked} />
          <small>Vises for alle, før de gætter. Skriv ikke dit navn.</small></label>}
        {moreLink ? <label className="field"><span>Link fra Spotify<em>valgfrit</em></span><input value={vals.link ?? ''} onChange={(e) => set('link', e.target.value.trim())} inputMode="url" placeholder="https://open.spotify.com/track/..." disabled={q.locked} />
          {vals.link && !/^https:\/\/(open\.spotify\.com|spotify\.link)\//.test(vals.link) && <small className="warn">Det ligner ikke et Spotify-link.</small>}</label>
          : !q.locked && <button type="button" className="text" onClick={() => setMoreLink(true)}>Indsæt et Spotify-link til netop din udgave</button>}
        {s.any && !q.locked && <button type="button" className="text danger" onClick={() => { onChange({}); onDone() }}>Fjern denne besvarelse</button>}
      </div>
      <div className="bar">{error && <Note tone="bad">{error}</Note>}
        <button className="btn" onClick={onDone}>{s.ready ? 'Færdig' : s.any ? 'Tilbage, jeg gør den færdig senere' : 'Tilbage'}</button>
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
