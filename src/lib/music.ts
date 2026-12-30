import { musik } from './api'

/**
 * Sangsøgning. Serverfunktionen “musik” finder sangen, det oprindelige årstal, album, cover og Spotify-link.
 * Svarer den ikke, spørges MusicBrainz direkte. Svarer ingen af dem, skriver gæsten selv.
 */
export interface Hit { key: string; artist: string; artists: string[]; title: string; album?: string; year?: number; cover?: string; link?: string; mbid?: string; duration_ms?: number }

interface MbRelease { title: string; status?: string; date?: string; 'release-group'?: { id: string; 'primary-type'?: string; 'secondary-types'?: string[] } }
export interface MbRecording {
  id: string; title: string; score: number; length?: number; 'first-release-date'?: string
  'artist-credit'?: { name: string; joinphrase?: string }[]; releases?: MbRelease[]
}

export const cleanQuery = (s: string) => s.replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, ' ').replace(/\b(AND|OR|NOT)\b/g, (w) => w.toLowerCase()).replace(/\s+/g, ' ').trim()
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '')

export function toHits(recs: MbRecording[]): Hit[] {
  const map = new Map<string, Hit & { score: number }>()
  for (const r of recs) {
    const credit = r['artist-credit'] ?? []
    if (!credit.length || r.score < 60) continue
    const artist = credit.map((c) => c.name + (c.joinphrase ?? '')).join('')
    const title = r.title
    const key = norm(artist) + '|' + norm(title)
    const year = Number(r['first-release-date']?.slice(0, 4)) || undefined
    const rel = [...(r.releases ?? [])]
      .filter((x) => x['release-group'] && !(x['release-group']['secondary-types'] ?? []).length)
      .sort((a, b) => Number(b['release-group']!['primary-type'] === 'Album') - Number(a['release-group']!['primary-type'] === 'Album') || (a.date ?? '9999').localeCompare(b.date ?? '9999'))[0]
    const hit = {
      key, artist, artists: credit.map((c) => c.name), title, album: rel?.title, year, mbid: r.id, duration_ms: r.length, score: r.score,
      cover: rel ? `https://coverartarchive.org/release-group/${rel['release-group']!.id}/front-500` : undefined,
    }
    const old = map.get(key)
    if (!old) map.set(key, hit)
    else {
      // Samme sang findes i mange udgaver. Behold det tidligste årstal og det bedste album.
      if (year && (!old.year || year < old.year)) { old.year = year; if (hit.cover) { old.cover = hit.cover; old.album = hit.album } }
      if (!old.cover && hit.cover) { old.cover = hit.cover; old.album = hit.album }
    }
  }
  return [...map.values()].sort((a, b) => b.score - a.score).slice(0, 6).map((h) => ({ ...h, score: undefined }))
}

const cache = new Map<string, Hit[]>()
let last = 0

export async function searchMusic(token: string, text: string, signal: AbortSignal): Promise<Hit[]> {
  const q = cleanQuery(text).toLowerCase()
  const known = cache.get(q); if (known) return known
  const keep = (h: Hit[]) => { cache.set(q, h); return h }
  try {
    const rows = await musik<{ artist: string; title: string; album?: string; mbid: string }[]>({ token, q }, signal, 9000)
    return keep(rows.map((r) => ({ ...r, key: norm(r.artist) + '|' + norm(r.title), artists: [r.artist] })))
  } catch { signal.throwIfAborted() }
  for (let i = 0; i < 4; i++) {
    const wait = Math.max(0, last + 1100 - Date.now()) + (i ? 700 * i + Math.random() * 900 : 0)
    await new Promise((r) => setTimeout(r, wait))
    signal.throwIfAborted(); last = Date.now()
    try {
      const r = await fetch(`https://musicbrainz.org/ws/2/recording?fmt=json&limit=60&dismax=true&query=${encodeURIComponent(q)}`, { signal: AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(8000)]) : signal })
      if (r.ok) return keep(toHits(((await r.json()) as { recordings: MbRecording[] }).recordings ?? []))
    } catch (e) { if (signal.aborted) throw e }
  }
  throw new Error('BUSY')
}

/** Årstal, album, cover og Spotify-link til den valgte sang. Null, hvis opslaget ikke svarer. */
export const lookUp = (token: string, h: Pick<Hit, 'artist' | 'title' | 'album' | 'mbid'>) =>
  musik<Partial<Hit>>({ token, pick: { artist: h.artist, title: h.title, album: h.album, mbid: h.mbid } }, undefined, 15000).catch(() => null)

const TRACK = /open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})(?![A-Za-z0-9])/
/** Samme krav som Mac'en, der spiller: et link til selve sangen. Et album, en playliste eller et kort link spiller ikke. */
export const playable = (v: { link?: string }) => TRACK.test(v.link ?? '')
/** Spotify deler tit linket med tekst omkring. Kun selve sangen gemmes. */
export const trackLink = (s: string) => { const m = TRACK.exec(s); return m ? 'https://open.spotify.com/track/' + m[1] : s.trim() }

/** Link, der åbner nummeret i Spotify-appen. Uden gæstens eget link åbnes en søgning. */
export const spotifyUrl = (t: { link?: string; artist?: string; title?: string; album?: string }) =>
  t.link ?? `https://open.spotify.com/search/${encodeURIComponent([t.artist, t.title ?? t.album].filter(Boolean).join(' '))}`
