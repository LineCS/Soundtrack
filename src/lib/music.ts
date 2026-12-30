/**
 * Opslag i MusicBrainz, en åben musikdatabase uden nøgle eller login.
 * Bruges kun som hjælp til at udfylde årstal, album og cover. Kan den ikke svare, skriver gæsten selv.
 */
export interface Hit { key: string; artist: string; artists: string[]; title: string; album?: string; year?: number; cover?: string; mbid: string; duration_ms?: number }

interface MbRelease { title: string; status?: string; date?: string; 'release-group'?: { id: string; 'primary-type'?: string; 'secondary-types'?: string[] } }
export interface MbRecording {
  id: string; title: string; score: number; length?: number; 'first-release-date'?: string
  'artist-credit'?: { name: string; joinphrase?: string }[]; releases?: MbRelease[]
}

const esc = (s: string) => s.replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, ' ').replace(/\b(AND|OR|NOT)\b/g, (w) => w.toLowerCase()).replace(/\s+/g, ' ').trim()
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '')

export function buildQuery(artist: string, title: string): string {
  const parts = [title && `recording:(${esc(title)})`, artist && `artist:(${esc(artist)})`].filter(Boolean)
  return `${parts.join(' AND ')} AND status:official AND primarytype:(album OR single OR ep) NOT secondarytype:(compilation OR live OR remix)`
}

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

export async function searchMusic(artist: string, title: string, signal: AbortSignal): Promise<Hit[]> {
  const q = buildQuery(artist, title)
  const known = cache.get(q); if (known) return known
  for (let i = 0; i < 5; i++) {
    const wait = Math.max(0, last + 1100 - Date.now()) + (i ? 700 * i + Math.random() * 900 : 0)
    await new Promise((r) => setTimeout(r, wait))
    signal.throwIfAborted(); last = Date.now()
    try {
      const r = await fetch(`https://musicbrainz.org/ws/2/recording?fmt=json&limit=60&query=${encodeURIComponent(q)}`, { signal: AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(8000)]) : signal })
      if (r.ok) { const h = toHits(((await r.json()) as { recordings: MbRecording[] }).recordings ?? []); cache.set(q, h); return h }
    } catch (e) { if (signal.aborted) throw e }
  }
  throw new Error('BUSY')
}

/** Link, der åbner nummeret i Spotify-appen. Uden gæstens eget link åbnes en søgning. */
export const spotifyUrl = (t: { link?: string; artist?: string; title?: string; album?: string }) =>
  t.link ?? `https://open.spotify.com/search/${encodeURIComponent([t.artist, t.title ?? t.album].filter(Boolean).join(' '))}`
