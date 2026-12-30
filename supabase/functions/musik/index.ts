// Slår sange op for gæsterne: søgning, originalt udgivelsesår, album, cover og Spotify-link.
// Kilder: ListenBrainz Labs og MusicBrainz (åbne data, ingen nøgle). Svar gemmes i quiz.music_cache.
// Kræver en gæsts token, så funktionen ikke er åben for alle.
const URL_ = Deno.env.get('SUPABASE_URL')!, SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const LABS = 'https://labs.api.listenbrainz.org/', UA = { 'user-agent': 'PartyMusicQuiz/1.0' }
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, apikey, authorization', 'access-control-allow-methods': 'POST, OPTIONS' }
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...CORS, 'content-type': 'application/json' } })
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '')
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function db(fn: string, args: unknown) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}`, 'content-type': 'application/json' }, body: JSON.stringify(args), signal: AbortSignal.timeout(5000) })
  const t = await r.text()
  if (!r.ok) throw new Error(t.includes('UNKNOWN_GUEST') ? 'UNKNOWN_GUEST' : 'DB')
  return t ? JSON.parse(t) : null
}
async function get(url: string) {
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(5000) })
      if (r.ok) return await r.json()
    } catch { /* prøv igen */ }
  }
  return null
}
const labs = (path: string, args: Record<string, string>) => get(`${LABS}${path}/json?${new URLSearchParams(args)}`)

// MusicBrainz tillader ét opslag i sekundet, så kaldene står i kø.
let queue: Promise<unknown> = Promise.resolve(), last = 0
function mb(path: string) {
  const run = async () => {
    for (let i = 0; i < 4; i++) {
      await sleep(Math.max(0, last + 1100 - Date.now()) + i * 200); last = Date.now()
      try {
        const r = await fetch('https://musicbrainz.org/ws/2/' + path, { headers: UA, signal: AbortSignal.timeout(6000) })
        if (r.ok) return await r.json()
        await r.body?.cancel()
      } catch { /* prøv igen */ }
    }
    return null
  }
  const p = queue.then(run); queue = p.catch(() => {}); return p
}
const esc = (s: string) => s.replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, ' ').replace(/\b(AND|OR|NOT)\b/g, (w) => w.toLowerCase()).replace(/\s+/g, ' ').trim()

interface Row { recording_name: string; recording_mbid: string; release_name: string; artist_credit_name: string }
interface Rec {
  id: string; title: string; score: number; length?: number; 'first-release-date'?: string; 'artist-credit'?: { name: string; joinphrase?: string }[]
  releases?: { title: string; date?: string; 'release-group'?: { id: string; 'primary-type'?: string; 'secondary-types'?: string[] } }[]
}
const credit = (r: Rec) => (r['artist-credit'] ?? []).map((c) => c.name + (c.joinphrase ?? '')).join('')
const VERSION = /\b(live|karaoke|remix|incomplete|instrumental|medley|tribute|demo|rework|cover|made famous|in the style)\b/i

async function search(q: string) {
  let rows: { artist: string; title: string; album?: string; mbid: string }[] = []
  const l = await labs('recording-search', { query: q }) as Row[] | null
  if (Array.isArray(l) && l.length) rows = l.map((r) => ({ artist: r.artist_credit_name, title: r.recording_name, album: r.release_name, mbid: r.recording_mbid }))
  else {
    const d = await mb(`recording?fmt=json&limit=25&query=${encodeURIComponent(`${esc(q)} AND status:official`)}`) as { recordings?: Rec[] } | null
    if (!d && !l) return null
    rows = (d?.recordings ?? []).map((r) => ({ artist: credit(r), title: r.title, album: r.releases?.[0]?.title, mbid: r.id }))
  }
  const seen = new Set<string>()
  const uniq = rows.filter((r) => { const k = norm(r.artist) + '|' + norm(r.title); if (!r.artist || !r.title || seen.has(k)) return false; seen.add(k); return true })
  // Originalen først: kunstneren står i søgningen, og titlen har ingen fremmed parentes som “(ABBA cover)”.
  const words = (x: string) => x.toLowerCase().normalize('NFKD').split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const asked = new Set(words(q))
  const rank = (r: { artist: string; title: string }) => {
    const w = words(r.artist), hit = w.filter((x) => asked.has(x)).length
    return (hit === w.length ? 3 : hit / w.length) - (/[([]/.test(r.title) && !/[([]/.test(q) && words(r.title.replace(/^[^([]*/, '')).some((x) => asked.has(x)) ? 2 : 0) - (VERSION.test(r.title + ' ' + r.artist) && !VERSION.test(q) ? 4 : 0)
  }
  return uniq.map((r, i) => ({ r, s: rank(r) - i / 100 })).sort((m, n) => n.s - m.s).slice(0, 7).map((x) => x.r)
}

const y = (t?: string) => Number(t?.slice(0, 4)) || Infinity
interface Found { year: number; album?: string; group?: string; mbid?: string; length?: number; artists?: string[] }
type Pick = { artist: string; title: string; mbid?: string; album?: string }

/** ListenBrainz: hurtig og stabil. Giver sangens hovedalbum og albummets første udgivelse. */
async function viaListenBrainz(a: Pick): Promise<Found | null> {
  if (!a.mbid) return null
  const api = 'https://api.listenbrainz.org/1/metadata/'
  const m = (await get(`${api}recording/?recording_mbids=${a.mbid}&inc=release`))?.[a.mbid]
  const group = m?.release?.release_group_mbid
  if (!group) return null
  const g = (await get(`${api}release_group/?release_group_mbids=${group}&inc=release`))?.[group]
  const own = norm(m.release.album_artist_name ?? '') === norm(a.artist)
  return { year: y(String(g?.release_group?.date ?? '')), album: own ? m.release.name : undefined, group: own ? group : undefined, length: m.recording?.length }
}

/** MusicBrainz: grundigst, men ofte optaget. Søgningen viser tit kun genudgivelser, så albummets egen første dato bruges. */
async function viaMusicBrainz(a: Pick): Promise<Found | null> {
  const q = `recording:(${esc(a.title)}) AND artist:(${esc(a.artist)}) AND status:official AND primarytype:(album OR single OR ep) NOT secondarytype:(compilation OR live OR remix)`
  const d = await mb(`recording?fmt=json&limit=100&query=${encodeURIComponent(q)}`) as { recordings?: Rec[] } | null
  const same = (d?.recordings ?? []).filter((r) => norm(r.title) === norm(a.title) && norm(credit(r)) === norm(a.artist))
  const rels = same.flatMap((r) => (r.releases ?? []).filter((x) => x['release-group'] && !(x['release-group']['secondary-types'] ?? []).length).map((x) => ({ x, r })))
  const ids = [...new Set(rels.map(({ x }) => x['release-group']!.id))].slice(0, 60)
  if (!ids.length) return null
  const g = await mb(`release-group?fmt=json&limit=100&query=${encodeURIComponent(`rgid:(${ids.join(' OR ')})`)}`) as { 'release-groups'?: (Rec & { 'primary-type'?: string })[] } | null
  const own = (g?.['release-groups'] ?? []).filter((x) => norm(credit(x)) === norm(a.artist) && x['first-release-date'])
  if (!own.length) return null
  const year = Math.min(...own.map((x) => y(x['first-release-date'])), ...same.map((r) => y(r['first-release-date'])))
  const first = own.filter((x) => y(x['first-release-date']) <= year + 1)
    .sort((m, n) => Number(n['primary-type'] === 'Album') - Number(m['primary-type'] === 'Album') || m['first-release-date']!.localeCompare(n['first-release-date']!))[0]
  const rec = rels.find(({ x }) => x['release-group']!.id === first?.id)?.r ?? same[0]
  return { year, album: first?.title, group: first?.id, mbid: rec.id, length: rec.length, artists: rec['artist-credit']?.map((c) => c.name) }
}

/** Sangen kan hedde noget lidt andet hos Spotify, så flere skrivemåder prøves på én gang. Den første, der giver svar, vinder. */
async function spotify(a: Pick, album?: string) {
  const ask = (track_name: string, release_name: string, artist_name = a.artist) => labs('spotify-id-from-metadata', { artist_name, release_name, track_name })
  // “Bangles” hedder “The Bangles” hos Spotify, og gæstesangere står ikke i kunstnernavnet.
  const lead = a.artist.replace(/\s+(?:feat\.?|ft\.?|featuring|med)\s.*$/i, '')
  const the = /^the\s/i.test(lead) ? lead.replace(/^the\s+/i, '') : 'The ' + lead
  const plain = a.title.replace(/\s*[([][^)\]]*[)\]]\s*$/, '')
  const all = await Promise.all([
    ask(a.title, album || a.title), a.album && a.album !== album ? ask(a.title, a.album) : null,
    a.mbid ? labs('spotify-id-from-mbid', { recording_mbid: a.mbid }) : null,
    ask(a.title, album || 'x', the), lead !== a.artist ? ask(a.title, album || 'x', lead) : null, plain && plain !== a.title ? ask(plain, album || 'x', lead) : null,
    ask(a.title + ' - Remastered 2009', 'x'), ask(a.title + ' - Remastered', 'x'), ask(a.title.replace(/\bPart\b/, 'Pt.'), 'x'), ask(a.title.replace(/\bPart\b/, 'Pt.') + ' - 2011 Remastered Version', 'x'),
  ])
  const id = all.map((r) => r?.[0]?.spotify_track_ids?.[0]).find((x) => /^\w{22}$/.test(x ?? ''))
  return id ? `https://open.spotify.com/track/${id}` : undefined
}

async function detail(a: Pick) {
  const [l, m] = await Promise.all([viaListenBrainz(a).catch(() => null), Promise.race([viaMusicBrainz(a).catch(() => null), sleep(8000).then(() => null)])])
  const year = Math.min(l?.year ?? Infinity, m?.year ?? Infinity)
  const album = m?.album ?? l?.album ?? a.album, group = m?.group ?? l?.group
  const link = await spotify(a, album)
  return {
    ok: Number.isFinite(year) && !!(m || l?.group), hit: {
      artist: a.artist, title: a.title, artists: m?.artists ?? [a.artist], mbid: m?.mbid ?? a.mbid, duration_ms: m?.length ?? l?.length ?? undefined, album,
      year: Number.isFinite(year) ? year : undefined, cover: group ? `https://coverartarchive.org/release-group/${group}/front-500` : undefined,
      link,
    },
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })
  try {
    const b = await req.json()
    const s = (v: unknown, n = 200) => String(v ?? '').trim().slice(0, n)
    const token = s(b.token, 100)
    if (b.pick) {
      const a = { artist: s(b.pick.artist), title: s(b.pick.title), album: s(b.pick.album) || undefined, mbid: /^[0-9a-f-]{36}$/.test(b.pick.mbid) ? b.pick.mbid : undefined }
      const key = `d4|${norm(a.artist)}|${norm(a.title)}`.slice(0, 300)
      const old = await db('music_get', { p_token: token, p_key: key })
      if (old) return json(old)
      if (!a.artist || !a.title) return json({ error: 'BAD' }, 400)
      const r = await detail(a)
      if (r.ok && r.hit.link) await db('music_put', { p_key: key, p_val: r.hit }).catch(() => {})
      return json(r.hit)
    }
    const q = s(b.q, 120); const key = `s2|${q.toLowerCase().replace(/\s+/g, ' ')}`
    const old = await db('music_get', { p_token: token, p_key: key })
    if (old) return json(old)
    if (q.length < 3) return json([])
    const r = await search(q)
    if (!r) return json({ error: 'BUSY' }, 503)
    if (r.length) await db('music_put', { p_key: key, p_val: r }).catch(() => {})
    return json(r)
  } catch (e) {
    return (e as Error).message === 'UNKNOWN_GUEST' ? json({ error: 'UNKNOWN_GUEST' }, 401) : json({ error: 'FAIL' }, 500)
  }
})
