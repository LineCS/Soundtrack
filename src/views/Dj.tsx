import { useEffect, useState } from 'react'
import { explain, rpc } from '../lib/api'
import { spotifyUrl } from '../lib/music'
import type { DjState, Track } from '../lib/types'
import { useLive, useWakeLock } from '../lib/useLive'
import { Note, Vinyl } from '../ui/bits'

export function Dj({ token }: { token: string }) {
  const { state: s, error, offline, refresh, offset } = useLive<DjState>('dj_state', { p_token: token }, ['flow'])
  const [err, setErr] = useState(''); const [now, setNow] = useState(Date.now()); const [ok, setOk] = useState(false)
  useWakeLock()
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t) }, [])
  const act = async (a: string) => { setErr(''); try { await rpc('dj_music', { p_token: token, p_action: a }); await refresh() } catch (e) { setErr(explain(e)) } }
  if (error) return <main className="phone center-page"><Vinyl /><Note tone="bad">Linket virker ikke. Bed quizmasteren om et nyt.</Note></main>
  if (!s) return <main className="phone center-page"><Vinyl spin /></main>
  if (!ok) return <main className="phone center-page"><Vinyl /><h1>DJ-siden</h1><p className="muted">Her ser du navnet på hvert nummer, før de andre gætter. Du ser aldrig, hvem der har valgt det. Hav Spotify åben på den enhed, der er forbundet til højttaleren.</p><button className="btn" onClick={() => setOk(true)}>Jeg er DJ</button></main>
  const playing = s.event.music_status === 'playing'
  const ms = s.music_elapsed_ms + (playing && s.music_started_at ? now + offset - new Date(s.music_started_at).getTime() : 0)
  const sec = Math.max(0, Math.floor(ms / 1000)); const over = s.music_seconds != null && sec >= s.music_seconds
  const t = s.entry?.track
  return <main className="phone dj">{offline && <div className="offline">Ingen forbindelse</div>}
    {t ? <><Vinyl spin={playing} /><p className="over">Besvarelse {s.entry!.number}</p><h1>{t.title ?? t.album}</h1><p className="lede">{t.artist}</p>{t.title && t.album && <p className="muted">{t.album}{t.year ? `, ${t.year}` : ''}</p>}
      <a className="btn huge" href={spotifyUrl(t)} target="_blank" rel="noreferrer" onClick={() => void act('play')}>Åbn i Spotify{!t.link && <small>Åbner en søgning. Vælg det øverste nummer.</small>}</a>
      <div className="row"><button className="btn ghost" onClick={() => void act(playing ? 'pause' : s.event.music_status === 'paused' ? 'resume' : 'play')}>{playing ? 'Jeg har stoppet musikken' : 'Musikken spiller'}</button></div>
      {s.event.music_status !== 'idle' && <p className={`timer ${over ? 'low' : ''}`}>{over ? 'Tid til at stoppe' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`}{s.music_seconds && !over ? ` af ${s.music_seconds} sek.` : ''}</p>}</>
      : <div className="center-page"><Vinyl /><h1>Klar</h1><p className="muted">Nummeret dukker op her, når quizmasteren viser næste besvarelse.</p></div>}
    {err && <Note tone="bad">{err}</Note>}
    {s.next && <Next t={s.next} />}
  </main>
}
const Next = ({ t }: { t: Track }) => <details className="panel"><summary>Gør det næste nummer klar</summary><p><strong>{t.title ?? t.album}</strong>, {t.artist}</p><a className="text" href={spotifyUrl(t)} target="_blank" rel="noreferrer">Åbn i Spotify</a><p className="fine">Kan ændre sig, hvis der kommer nye besvarelser.</p></details>
