import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, rpc, subscribe } from './api'
import type { Entry, EventPublic } from './types'

interface Live<T> { state: T | null; error: ApiError | null; offline: boolean; refresh: () => Promise<void>; offset: number }

/**
 * Holder en visning i sync: henter hele tilstanden, når Realtime melder en ændring,
 * og poller som reserve. Genindlæsning og tabt forbindelse kræver derfor ingen særlig håndtering.
 */
export function useLive<T extends { event: EventPublic }>(fn: string, args: Record<string, unknown> | null, kinds: string[]): Live<T> {
  const [state, setState] = useState<T | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [offline, setOffline] = useState(false)
  const [offset, setOffset] = useState(0)
  const key = JSON.stringify([fn, args])
  const seq = useRef(0); const done = useRef(0); const live = useRef(false)

  const refresh = useCallback(async () => {
    const [f, a] = JSON.parse(key) as [string, Record<string, unknown> | null]
    if (!a) return
    const n = ++seq.current
    try {
      const s = await rpc<T>(f, a)
      if (n < done.current) return // et nyere svar er allerede vist
      done.current = n
      setState(s); setError(null); setOffline(false)
      setOffset(new Date(s.event.now).getTime() - Date.now())
    } catch (e) {
      if (n < done.current) return
      if (e instanceof ApiError && e.code !== 'OFFLINE') setError(e)
      else setOffline(true)
    }
  }, [key])

  useEffect(() => {
    seq.current++; done.current = seq.current
    setState(null); setError(null)
    if (JSON.parse(key)[1] === null) return
    let stop = false; let timer = 0
    const loop = async () => {
      if (document.visibilityState === 'visible' || fn !== 'guest_state') await refresh()
      if (!stop) timer = window.setTimeout(loop, live.current ? 7000 : 2500)
    }
    void loop()
    const wake = () => { if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', wake); window.addEventListener('online', wake); window.addEventListener('pageshow', wake)
    return () => { stop = true; clearTimeout(timer); document.removeEventListener('visibilitychange', wake); window.removeEventListener('online', wake); window.removeEventListener('pageshow', wake) }
  }, [key, fn, refresh])

  const eventId = state?.event.id
  const kindKey = kinds.join()
  useEffect(() => {
    if (!eventId) return
    let t = 0
    const off = subscribe(eventId, (k) => {
      if (!kindKey.split(',').includes(k)) return
      clearTimeout(t); t = window.setTimeout(() => void refresh(), 40)
    }, (ok) => { live.current = ok; if (ok) void refresh() })
    return () => { live.current = false; clearTimeout(t); off() }
  }, [eventId, kindKey, refresh])

  return { state, error, offline, refresh, offset }
}

/** Sekunder tilbage til en frist, justeret for forskelle mellem telefonens og serverens ur. */
export function useCountdown(deadline: string | null | undefined, offset: number): number | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!deadline) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [deadline])
  if (!deadline) return null
  return Math.max(0, Math.ceil((new Date(deadline).getTime() - now - offset) / 1000))
}

/**
 * Melder til serveren, når svartiden er gået. Serveren bruger sit eget ur og tager kun ét trin, uanset hvor mange der melder.
 * wait giver TV og panel forspring, så telefonerne kun er reserve.
 */
export function useTimeUp(ev: EventPublic | undefined, entry: Entry | undefined, offset: number, refresh: () => Promise<void>, wait = 0) {
  const event = ev?.id; const deadline = !ev?.paused && ev?.screen === 'entry' && entry?.phase === 'guessing' ? entry.deadline : null
  useEffect(() => {
    if (!event || !deadline) return
    let timer = 0, stop = false
    const call = async () => {
      try { await rpc('time_up', { p_event: event }); await refresh() } catch { /* prøves igen */ }
      if (!stop) timer = window.setTimeout(() => void call(), 1500)
    }
    timer = window.setTimeout(() => void call(), Math.max(0, new Date(deadline).getTime() - Date.now() - offset + 2050 + wait))
    return () => { stop = true; clearTimeout(timer) }
    // offset svinger lidt ved hver hentning og må ikke starte forfra
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event, deadline, refresh, wait])
}

/** Sand et øjeblik, efter at et trin er skiftet. Så rammer et tryk, der var på vej, ikke det næste trin i stedet. */
export function useFresh(entry: Entry | undefined): boolean {
  const key = entry ? `${entry.id}:${entry.part}:${entry.phase}` : ''
  const [seen, setSeen] = useState(key)
  useEffect(() => { if (seen === key) return; const t = setTimeout(() => setSeen(key), 1000); return () => clearTimeout(t) }, [key, seen])
  return seen !== key
}

/** Holder skærmen tændt på TV og kontrolpanel, hvor browseren understøtter det. */
export function useWakeLock() {
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null
    const get = async () => {
      try {
        const w = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock
        if (document.visibilityState === 'visible' && w) lock = await w.request('screen')
      } catch { /* ikke understøttet */ }
    }
    void get(); document.addEventListener('visibilitychange', get)
    return () => { document.removeEventListener('visibilitychange', get); void lock?.release() }
  }, [])
}
