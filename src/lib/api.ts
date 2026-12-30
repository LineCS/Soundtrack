import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Offentlige værdier, som må ligge i frontend. Nøglen giver kun adgang til funktionerne i public, der selv kræver et token.
// Under udvikling bruges den lokale database gennem Vites proxy.
const URL_ = import.meta.env.DEV ? (typeof location === 'undefined' ? '' : location.origin) : 'https://abgzvmpyturdzyuocakg.supabase.co'
const KEY = import.meta.env.DEV ? '' : 'sb_publishable_ThlFm0ukfqKKVkJSDuNQ6g_9HEmqx8r'

const MESSAGES: Record<string, string> = {
  NO_EVENT: 'Vi kan ikke finde arrangementet. Tjek koden, eller scan QR-koden igen.',
  NAME_TAKEN: 'Navnet er allerede i brug. Tilføj et efternavn, eller bed quizmasteren om et nyt link, hvis det er dig.',
  BAD_NAME: 'Skriv et navn på højst 40 tegn.',
  FULL: 'Der er ikke plads til flere deltagere.',
  FINISHED: 'Quizzen er slut.',
  CLOSED: 'Der er lukket for besvarelser.',
  LOCKED: 'Denne besvarelse er allerede vist i quizzen og kan ikke ændres.',
  TOO_FEW: 'Du mangler at udfylde nogle kategorier, før du kan sende.',
  GUESS_CLOSED: 'Der er lukket for gæt.',
  UNKNOWN_GUEST: 'Din adgang er udløbet. Bed quizmasteren om et nyt link.',
  NOT_ADMIN: 'Du er blevet logget ud. Log ind igen.',
  NO_ANSWERS: 'Der er ingen færdige besvarelser endnu.',
  CONFIRM: 'Navnet passer ikke. Skriv arrangementets navn præcist.',
  ROUND_PLAYED: 'Kategorien er allerede brugt i quizzen. Slå den fra i stedet.',
  BAD_TITLE: 'Kategorien skal have en titel.',
  BAD_ACTION: 'Det kan ikke lade sig gøre lige nu.',
  PAUSED: 'Quizzen er på pause. Fortsæt først.',
  BAD_CODE: 'Koden er forkert eller allerede brugt.',
  WEAK_PASSWORD: 'Vælg en adgangskode på mindst 10 tegn.',
  BAD_PASSWORD: 'Forkert adgangskode.',
  TOO_MANY: 'For mange forsøg. Vent ti minutter.',
  OFFLINE: 'Ingen forbindelse. Vi prøver igen.',
}

export class ApiError extends Error {
  constructor(public code: string) { super(MESSAGES[code] ?? 'Noget gik galt. Prøv igen.') }
}
export const explain = (e: unknown) => (e instanceof ApiError ? e.message : 'Noget gik galt. Prøv igen.')

export async function rpc<T = void>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(KEY ? { apikey: KEY } : {}) },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(12000),
    })
  } catch {
    throw new ApiError('OFFLINE')
  }
  const text = await res.text()
  let data: unknown
  try { data = text ? JSON.parse(text) : null } catch { throw new ApiError('OFFLINE') }
  if (!res.ok) throw new ApiError(res.status >= 500 ? 'OFFLINE' : ((data as { message?: string })?.message ?? 'UNKNOWN'))
  return data as T
}

/** Prøver igen ved netværksfejl. Bruges kun til kald, der tåler at blive gentaget. */
export async function rpcRetry<T = void>(fn: string, args: Record<string, unknown>, tries = 4): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await rpc<T>(fn, args) } catch (e) {
      if (!(e instanceof ApiError) || e.code !== 'OFFLINE' || i >= tries - 1) throw e
      await new Promise((r) => setTimeout(r, 600 * 2 ** i))
    }
  }
}

/** Serverfunktion til musikopslag. Findes ikke i den lokale testopsætning, og så bruges reserven i music.ts. */
export async function musik<T>(body: Record<string, unknown>, signal: AbortSignal | undefined, ms: number): Promise<T> {
  const timeout = AbortSignal.timeout(ms)
  const r = await fetch(`${URL_}/functions/v1/musik`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(KEY ? { apikey: KEY } : {}) }, body: JSON.stringify(body),
    signal: signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : timeout,
  })
  if (!r.ok) throw new Error('BUSY')
  return await r.json() as T
}

let client: SupabaseClient | null = null
/** Realtime fortæller kun, at noget er ændret. Selve indholdet hentes altid med rpc. */
export function subscribe(eventId: string, onChange: (kind: string) => void, onStatus: (ok: boolean) => void): () => void {
  if (!KEY) return () => {}
  client ??= createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  const c = client
  const ch = c.channel('event:' + eventId)
    .on('broadcast', { event: 'changed' }, (m) => onChange((m.payload as { kind?: string })?.kind ?? 'flow'))
    .subscribe((s) => onStatus(s === 'SUBSCRIBED'))
  return () => { void c.removeChannel(ch) }
}
